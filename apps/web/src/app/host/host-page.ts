import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type CommandAck,
  DEFAULT_ROUND_SETTINGS,
  FIXED_OFFSET_SECONDS,
  GUESS_FIELDS,
  type GuessField,
  type HostSnapshot,
  type Phase,
  isAfterRound,
  type Judgement,
  MAX_PLAYLIST_LINK_LENGTH,
  type PlaylistPick,
  type PlaylistSummary,
  RANDOM_START_FRACTION,
  ROUND_LENGTH_SECONDS,
  type RoundSettings,
  START_POSITIONS,
  type StartPosition,
  type Theme,
} from '@blindspot/shared';
import { injectCountdown } from '../session/countdown';
import { initialOf } from '../session/initial';
import { HostCallTag } from '../session/host-call-tag';
import { JudgementMark } from '../session/judgement-mark';
import { GUESS_FIELD_NAMES, guessLabel } from '../session/guess-fields';
import { phaseLabel } from '../session/phase-label';
import { onPodium } from '../session/podium';
import { pointsLabel, pointsWon } from '../session/score-labels';
import { keepScreenAwake } from '../session/screen-wake-lock';
import { injectSession } from '../session/session-socket';
import { HOST_AUDIO } from './host-audio';
import { loadHostPreferences, saveHostPreferences } from './host-preferences';
import { THEME_FILES } from './theme-files';
import { type ThemeCue, ThemePlayback } from './theme-playback';
import { ConfirmDialog } from './confirm-dialog';
import { PlayerAvatar } from './player-avatar';

/**
 * The Host Console, opened on the Host's laptop at 127.0.0.1: Setup signs the
 * Host in to Spotify if the server needs it, picks a listed Playlist or pastes
 * a Playlist link, and starts the Session. A volume slider and a Music toggle are always there, and
 * the settings drawer opens in any phase once the Host is signed in, its changes applying from the
 * next Round.
 * Each phase has one main button, kept in view and run by Space; Esc cancels a confirm.
 * From Joining it starts the first Round, and from each Reveal the next one until every track has
 * played or been skipped: between Rounds it shows the track up next, which the Host may skip. It
 * always shows the current track and each Player's Guess text as it arrives, then every
 * Player's points at the Reveal. If the music stops, on the server or in Spotify here, a
 * "Music stopped" banner offers Sign in again and Reconnect, and no Round starts until it works
 * again. If Spotify can't start playing here at all, it says why: the account isn't Premium, or this
 * browser or address can't play Spotify. From the ⋯ menu, once the Host confirms, End Session reveals the
 * Round playing and leaves no Round to play; the last Reveal offers Final results, which show the
 * final Standings as they arrive, and from them a New Session starts again. Between Rounds it plays a
 * Theme (ADR 0006): the Lobby Theme in Joining, the Reveal Theme at each Reveal, and the Results
 * Theme at the Results, showing its Spotify track in the header while it plays.
 */
@Component({
  selector: 'bs-host-page',
  imports: [ConfirmDialog, HostCallTag, JudgementMark, NgTemplateOutlet, PlayerAvatar],
  host: {
    '(document:keydown.escape)': 'closeMenus()',
    // The Host's first click anywhere lets the Themes play: browsers let a page play audio only after one.
    '(document:click)': 'unlockThemes()',
    '(document:keydown.space)': 'runMainAction($event)',
  },
  template: `
    <div class="console">
      <header class="bar">
        <div class="brand">
          <span class="wordmark">Blindspot</span>
          <h1>Host Console</h1>
        </div>
        @if (!session.closedMessage()) {
          <p class="phase" [style.--dot]="phaseDot()">
            <i aria-hidden="true" class="dot"></i>
            <span data-phase>{{ phase() }}</span>
          </p>
          <!-- Always there: the Host sets the room's sound without pausing the game. -->
          <label data-volume class="volume">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" class="icon">
              <path d="M11 5 6 9H2v6h4l5 4V5z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              <path d="M19 5a10 10 0 0 1 0 14" />
            </svg>
            Volume
            <input
              #volumeSlider
              type="range"
              min="0"
              max="100"
              step="1"
              [value]="volume()"
              (input)="setVolume(+volumeSlider.value)"
            />
          </label>
          <!-- Silences every Theme without muting the Rounds' tracks. -->
          <label data-music class="music">
            <input
              #musicToggle
              type="checkbox"
              role="switch"
              [checked]="music()"
              (change)="setMusic(musicToggle.checked)"
            />
            Music
          </label>
          @if (themes.heard(); as heard) {
            <!-- The Theme's Spotify track, as the Host Console shows any it plays (ADR 0001). -->
            <p data-theme class="theme-heard">
              @if (heard.coverUrl) {
                <img [src]="heard.coverUrl" alt="" width="32" height="32" />
              }
              <span class="theme-title">{{ heard.title }}</span>
              <span class="theme-artists">{{ heard.artists.join(', ') }}</span>
            </p>
          }
          @if (snapshot() && !signedOut()) {
            <!-- The settings drawer opens in any phase once the Host is signed in; the server applies
                 changes from the next Round. -->
            <button
              type="button"
              class="pill settings-button"
              aria-controls="settings-drawer"
              [attr.aria-expanded]="settingsOpen()"
              (click)="settingsOpen.update((open) => !open)"
            >
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" class="icon">
                <path d="M4 6h9M19 6h1M4 12h3M13 12h7M4 18h11M21 18h-1" />
                <circle cx="16" cy="6" r="2.5" />
                <circle cx="10" cy="12" r="2.5" />
                <circle cx="18" cy="18" r="2.5" />
              </svg>
              Settings
            </button>
          }
          @if (moreMenu(); as menu) {
            <!-- The ⋯ menu: Back to Setup before the first Round, End Session after it. -->
            <div class="more">
              <button
                #moreButton
                type="button"
                class="pill more-button"
                aria-label="More"
                aria-haspopup="menu"
                [attr.aria-expanded]="menuOpen()"
                (click)="menuOpen.update((open) => !open)"
              >
                <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
                  <circle cx="5" cy="12" r="2.2" />
                  <circle cx="12" cy="12" r="2.2" />
                  <circle cx="19" cy="12" r="2.2" />
                </svg>
              </button>
              @if (menuOpen()) {
                <div role="menu" class="menu">
                  @if (menu === 'backToSetup') {
                    <button type="button" role="menuitem" (click)="backToSetup()">
                      Back to Setup
                    </button>
                  } @else {
                    <button type="button" role="menuitem" (click)="askToEndSession()">
                      End Session
                    </button>
                  }
                </div>
              }
            </div>
          }
        }
      </header>
      @if (session.closedMessage(); as message) {
        <main class="columns">
          <p role="alert" class="banner">{{ message }}</p>
        </main>
      } @else {
        <div class="columns">
          <main class="main">
            @if (snapshot()?.musicStop; as stop) {
              <!-- First, above everything: the Round on runs to its timer, and the Host decides what
                   happens to it. -->
              <div role="alert" data-music-stopped class="banner music-stopped">
                <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" class="icon">
                  <path d="M12 3 2 20h20L12 3z" />
                  <path d="M12 10v4M12 17.5v.5" />
                </svg>
                <div class="music-stopped-text">
                  <p><strong>Music stopped</strong></p>
                  <p>{{ stop.reconnectFailed ? 'Still stopped: ' + stop.reason : stop.reason }}</p>
                  @if (roundWaitsForMusic()) {
                    <p>The Round waits for the music.</p>
                  }
                </div>
                <a href="/login">Sign in again</a>
                @let reconnecting = stop.reconnecting || readyingAudio();
                <button
                  type="button"
                  class="pill coral-filled"
                  [disabled]="reconnecting"
                  (click)="reconnectMusic()"
                >
                  {{ reconnecting ? 'Reconnecting…' : 'Reconnect' }}
                </button>
              </div>
            }
            @if (skippedToast(); as toast) {
              <p role="status" data-toast class="toast">{{ toast }}</p>
            }
            @if (snapshot()?.playbackStopped) {
              <p role="alert" class="banner">Playback keeps failing: check Spotify</p>
            }
            @switch (audio.failure()) {
              @case ('premium') {
                <div role="alert" data-audio-failure class="banner">
                  <p><strong>Blindspot needs Spotify Premium</strong></p>
                  <p>Spotify plays music in a browser only for Premium accounts.</p>
                  <a href="/login">Sign in with a Premium account</a>
                </div>
              }
              @case ('browser') {
                <!-- A hard stop: nothing falls back to Spotify Connect (ADR 0002). -->
                <div role="alert" data-audio-failure class="banner">
                  <p><strong>Spotify can’t play in this browser</strong></p>
                  <p>
                    Open {{ hostConsoleAddress }} in an up-to-date Chrome, Edge, Firefox or Safari
                    on the laptop running Blindspot.
                  </p>
                </div>
              }
            }

            @if (snapshot(); as snapshot) {
              @switch (snapshot.phase) {
                @case ('setup') {
                  @if (snapshot.signIn.status === 'signedOut') {
                    <section aria-labelledby="sign-in" class="sign-in">
                      <div data-equaliser aria-hidden="true" class="equaliser">
                        @for (bar of equaliserBars; track $index) {
                          <i [style.background]="bar.color" [style.animation-delay]="bar.delay"></i>
                        }
                      </div>
                      <h2 id="sign-in">Sign in</h2>
                      @if (snapshot.signIn.error; as error) {
                        <p role="alert" class="sign-in-error">{{ error }}</p>
                      }
                      <p class="lead">Blindspot plays the music from your own Spotify Playlists.</p>
                      <a href="/login" class="sign-in-link">Sign in to Spotify</a>
                      <p class="premium">Playing in the browser needs Spotify Premium.</p>
                    </section>
                  } @else {
                    <!-- Signed in: the Playlists as cards, then a pasted link, then the pick. -->
                    <section aria-labelledby="pick-playlist" class="picker">
                      <h2 id="pick-playlist" class="display-heading">Pick a Playlist</h2>
                      @switch (snapshot.playlists?.status) {
                        @case ('loading') {
                          <p class="note">Loading your Playlists…</p>
                        }
                        @case ('failed') {
                          <p role="alert" class="note failed">{{ playlistsError() }}</p>
                        }
                        @case ('listed') {
                          <ul data-playlists class="playlists">
                            @for (playlist of listedPlaylists(); track playlist.id) {
                              <li>
                                <button
                                  type="button"
                                  class="playlist"
                                  [attr.aria-pressed]="snapshot.playlist?.id === playlist.id"
                                  [disabled]="playlist.unavailableReason !== null"
                                  [attr.aria-describedby]="
                                    playlist.unavailableReason === null
                                      ? null
                                      : 'unavailable-' + playlist.id
                                  "
                                  (click)="pickPlaylist(playlist.id)"
                                >
                                  @let cover = coverColours(playlist);
                                  <!-- A Playlist comes with no picture: its tile is drawn from its id. -->
                                  <span
                                    data-cover
                                    aria-hidden="true"
                                    class="cover"
                                    [style.--back]="cover.back"
                                    [style.--disc]="cover.disc"
                                  ></span>
                                  <span class="playlist-text">
                                    <span class="playlist-name">{{ playlist.name }}</span>
                                    @if (playlist.itemCount !== null) {
                                      <!-- The leading space keeps the card's name from running on. -->
                                      <span class="playlist-count">
                                        {{ playlist.itemCount }} items</span
                                      >
                                    }
                                  </span>
                                </button>
                                @if (playlist.unavailableReason; as reason) {
                                  <p [id]="'unavailable-' + playlist.id" class="note">
                                    {{ reason }}
                                  </p>
                                }
                              </li>
                            }
                          </ul>
                        }
                      }
                      <form class="link-form" (submit)="pastePlaylistLink($event, playlistLink)">
                        <label class="link-field">
                          Playlist link
                          <input
                            #playlistLink
                            type="text"
                            inputmode="url"
                            autocomplete="off"
                            [maxLength]="maxPlaylistLinkLength"
                            placeholder="https://open.spotify.com/playlist/…"
                          />
                        </label>
                        <button type="submit" class="pill load-button">Load</button>
                      </form>
                      @if (snapshot.playlist; as picked) {
                        <p
                          data-playlist-status
                          class="pick-status"
                          [attr.data-status]="picked.status"
                          [attr.role]="picked.status === 'failed' ? 'alert' : null"
                        >
                          @if (picked.status === 'loaded') {
                            <svg
                              aria-hidden="true"
                              width="20"
                              height="20"
                              viewBox="0 0 24 24"
                              class="icon"
                            >
                              <path d="M4 12.5l5 5L20 6.5" />
                            </svg>
                          }
                          {{ pickStatus(picked) }}
                        </p>
                      }
                    </section>
                  }
                }
                @case ('joining') {
                  <!-- Joining (#132): the locked Playlist, how Players join, then the track up next. -->
                  <section aria-labelledby="joining" class="joining">
                    <div class="joining-head">
                      <h2 id="joining">Joining</h2>
                      @if (snapshot.playlist; as picked) {
                        @if (picked.status === 'loaded') {
                          <p class="locked">
                            <b>{{ picked.name }}</b> · {{ picked.loadedCount }} tracks, locked
                          </p>
                        }
                      }
                    </div>
                    <p class="tip">
                      Players join from the QR code on the TV. Start the first Round once everyone
                      is in.
                    </p>
                    <ng-container [ngTemplateOutlet]="upNext" />
                  </section>
                }
                @case ('round') {
                  @if (snapshot.round; as round) {
                    <section aria-labelledby="round" class="round">
                      <div class="now-playing">
                        <!-- The countdown: the only thing on the Host Console that moves. -->
                        <div role="timer" class="ring">
                          <i aria-hidden="true" class="ring-border"></i>
                          <p class="ring-face">
                            @let left = countdown();
                            @if (left !== null) {
                              <!-- Pink for the last 5 seconds. -->
                              <span data-countdown [attr.data-urgent]="left <= 5 ? '' : null">{{
                                left
                              }}</span>
                              <span class="left"> s left</span>
                            } @else {
                              <span class="starting">Starting the track…</span>
                            }
                          </p>
                        </div>
                        <div class="playing">
                          <h2 id="round">Round {{ round.number }}</h2>
                          <p class="eyebrow">Playing now · only you see it</p>
                          <ng-container
                            [ngTemplateOutlet]="trackDetails"
                            [ngTemplateOutletContext]="{ $implicit: round.track }"
                          />
                        </div>
                        <button
                          #voidButton
                          type="button"
                          class="pill coral"
                          (click)="confirmingVoid.set(true)"
                        >
                          Void Round
                        </button>
                        @if (confirmingVoid()) {
                          <bs-confirm-dialog
                            heading="Void this Round?"
                            confirmLabel="Yes, void it"
                            [returnFocus]="voidButton"
                            (confirmed)="voidRound()"
                            (cancelled)="confirmingVoid.set(false)"
                          >
                            The music stops and the Round scores nothing.
                          </bs-confirm-dialog>
                        }
                      </div>
                      @if (roundToResume() === round.number) {
                        <!-- A refresh mid-Round left this page silent: the click unlocks audio again. -->
                        <button
                          type="button"
                          class="pill resume"
                          data-resume-music
                          (click)="resumeMusic(round.number)"
                        >
                          Click to resume music
                        </button>
                      }
                      <ng-container [ngTemplateOutlet]="guessesTable" />
                    </section>
                  }
                }
                @case ('reveal') {
                  @if (snapshot.round; as round) {
                    <section aria-labelledby="reveal" class="reveal">
                      <h2 id="reveal">Reveal · Round {{ round.number }}</h2>
                      <ng-container
                        [ngTemplateOutlet]="trackDetails"
                        [ngTemplateOutletContext]="{ $implicit: round.track }"
                      />
                      <ng-container [ngTemplateOutlet]="guessesTable" />
                      <ng-container [ngTemplateOutlet]="nextRoundOrResults" />
                    </section>
                  }
                }
                @case ('voided') {
                  @if (snapshot.round; as round) {
                    <!-- Laid out like the Reveal, with no points in place of the Guesses. -->
                    <section aria-labelledby="voided" class="reveal">
                      <h2 id="voided">Round {{ round.number }} voided</h2>
                      <ng-container
                        [ngTemplateOutlet]="trackDetails"
                        [ngTemplateOutletContext]="{ $implicit: round.track }"
                      />
                      <p class="no-points">No points this Round.</p>
                      <ng-container [ngTemplateOutlet]="nextRoundOrResults" />
                    </section>
                  }
                }
                @case ('results') {
                  <!-- The final Standings, a centred column of pill rows: ranks 1–3 larger, in
                       each Player's neon colour. -->
                  <section aria-labelledby="results" class="results">
                    <div class="results-heading">
                      <h2 id="results">Final results</h2>
                      <p>{{ resultsNote() }}</p>
                    </div>
                    <ol data-standings class="standings">
                      @for (line of standingLines(); track line.nickname) {
                        <li
                          [attr.data-podium]="line.podium ? '' : null"
                          [style.--player-color]="line.color"
                        >
                          <span data-rank class="rank">{{ line.rank }}</span>
                          <span data-avatar aria-hidden="true" class="avatar">{{
                            line.initial
                          }}</span>
                          <span data-nickname class="nickname">{{ line.nickname }}</span>
                          <span data-points class="points">{{ pointsLabel(line.points) }}</span>
                        </li>
                      }
                    </ol>
                  </section>
                }
              }

              <!-- Between Rounds once Round 1 has started: the track up next, unless no Round is left
             and the main button offers only Final results. -->
              <ng-template #nextRoundOrResults>
                @if (!onlyResultsLeft()) {
                  <ng-container [ngTemplateOutlet]="upNext" />
                }
              </ng-template>

              <ng-template #guessesTable>
                <!-- Named by "Guesses" alone: at the Reveal the hint on overruling describes it. -->
                <table
                  data-guesses
                  class="guesses"
                  aria-labelledby="guesses-name"
                  [attr.aria-describedby]="snapshot.phase === 'reveal' ? 'overrule-hint' : null"
                >
                  <caption>
                    <span class="caption-row">
                      <span id="guesses-name">Guesses</span>
                      @if (snapshot.phase === 'reveal') {
                        <span id="overrule-hint" class="hint">
                          Tap a right or wrong Guess to overrule it. Points update on every display.
                        </span>
                      }
                    </span>
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" class="player-column">Player</th>
                      @for (field of guessFields; track field) {
                        <th scope="col" [attr.data-field]="field">{{ fieldNames[field] }}</th>
                      }
                      @if (snapshot.phase === 'reveal') {
                        <th scope="col" data-points>Points</th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (player of guesses(); track player.nickname) {
                      <tr>
                        <th scope="row">
                          <span class="who">
                            <bs-player-avatar
                              [nickname]="player.nickname"
                              [color]="player.avatar.color"
                              [online]="player.avatar.online"
                            />
                            <span class="nickname">{{ player.nickname }}</span>
                          </span>
                        </th>
                        @for (field of guessFields; track field) {
                          <td
                            [attr.data-field]="field"
                            [attr.data-guess]="player.guesses[field]?.status ?? 'open'"
                          >
                            @let judgement = player.judgements?.[field];
                            @if (judgement) {
                              <!-- Judged: a pill, or a passed Guess's text, then any Host call tag. -->
                              <span class="judged" [attr.data-judged]="judgement">
                                @if (snapshot.phase === 'reveal' && judgement !== 'passed') {
                                  <!-- Tapping a right or wrong Guess flips it: the server rescores the Round. -->
                                  <button
                                    type="button"
                                    data-overrule
                                    [attr.aria-label]="
                                      overruleLabel(player.nickname, field, judgement)
                                    "
                                    (click)="overrule(player.nickname, field)"
                                  >
                                    <span class="guess-text">{{
                                      label(player.guesses[field])
                                    }}</span>&ngsp;<bs-judgement-mark [judgement]="judgement" />
                                  </button>
                                } @else {
                                  <span class="guess-text">{{
                                    label(player.guesses[field])
                                  }}</span>&ngsp;<bs-judgement-mark [judgement]="judgement" />
                                }
                                @if (player.hostCalls[field]) {
                                  <bs-host-call-tag />
                                }
                              </span>
                            } @else {
                              {{ label(player.guesses[field]) }}
                            }
                          </td>
                        }
                        @if (snapshot.phase === 'reveal') {
                          <td data-points>
                            {{ player.score ? pointsWon(player.score.points) : '' }}
                          </td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </ng-template>

              <!-- The next Round's track, which only the Host sees, and Skip to drop it unplayed:
             never the last track in Joining, so Round 1 can always start. -->
              <ng-template #upNext>
                @if (snapshot.upNext; as next) {
                  <section data-up-next aria-labelledby="up-next" class="up-next">
                    <div class="up-next-track">
                      <h3 id="up-next" class="eyebrow">Up next · only you see it</h3>
                      <ng-container
                        [ngTemplateOutlet]="trackDetails"
                        [ngTemplateOutletContext]="{ $implicit: next }"
                      />
                    </div>
                    @if (snapshot.phase !== 'joining' || snapshot.tracksLeft > 1) {
                      <button
                        type="button"
                        class="pill"
                        (click)="session.send({ type: 'skipTrack', trackId: next.id })"
                      >
                        <svg
                          aria-hidden="true"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          class="icon"
                        >
                          <path d="M5 5l10 7-10 7V5z" />
                          <path d="M19 5v14" />
                        </svg>
                        Skip
                      </button>
                    }
                  </section>
                }
              </ng-template>

              <ng-template #trackDetails let-track>
                <figure data-track>
                  @if (track.coverUrl) {
                    <img [src]="track.coverUrl" alt="" width="160" height="160" />
                  }
                  <figcaption>
                    <strong>{{ track.title }}</strong>
                    <span>{{ track.artists.join(', ') }}</span>
                  </figcaption>
                </figure>
              </ng-template>
            }
          </main>
          @if (snapshot(); as snapshot) {
            @if (drawerShown() || playersShown()) {
              <!-- The right-hand column: the settings drawer and the Players, below the main one
                   in a narrow window. -->
              <div class="side">
                @if (drawerShown()) {
                  <aside
                    id="settings-drawer"
                    data-settings-drawer
                    class="panel settings"
                    aria-labelledby="settings-title"
                  >
                    <div class="settings-head">
                      <h2 id="settings-title">Settings</h2>
                      <p>Changes apply from the next Round.</p>
                    </div>
                    <fieldset class="settings-fields">
                      <legend class="eyebrow">Round settings</legend>
                      <div class="setting">
                        <div class="setting-head">
                          <label for="round-length">Round length</label>
                          <output for="round-length">{{ settings().roundLengthSeconds }} s</output>
                        </div>
                        <input
                          #roundLength
                          id="round-length"
                          type="range"
                          [min]="roundLengthLimits.min"
                          [max]="roundLengthLimits.max"
                          [step]="roundLengthLimits.step"
                          [value]="settings().roundLengthSeconds"
                          (change)="setSettings({ roundLengthSeconds: +roundLength.value })"
                        />
                      </div>
                      <fieldset class="start-positions">
                        <legend>Start position</legend>
                        @for (position of startPositions; track position) {
                          <label class="radio-row">
                            <input
                              type="radio"
                              name="start-position"
                              [value]="position"
                              [checked]="settings().startPosition === position"
                              (change)="setSettings({ startPosition: position })"
                            />
                            {{ startPositionLabels[position] }}
                          </label>
                        }
                        <!-- Dimmed, and disabled, unless the Round starts at a fixed offset. -->
                        <div
                          data-offset
                          class="setting offset"
                          [class.dimmed]="settings().startPosition !== 'fixed'"
                        >
                          <div class="setting-head">
                            <label for="fixed-offset">Offset</label>
                            <output for="fixed-offset">{{
                              minutesAndSeconds(settings().fixedOffsetSeconds)
                            }}</output>
                          </div>
                          <input
                            #fixedOffset
                            id="fixed-offset"
                            type="range"
                            [min]="fixedOffsetLimits.min"
                            [max]="fixedOffsetLimits.max"
                            [step]="fixedOffsetLimits.step"
                            [disabled]="settings().startPosition !== 'fixed'"
                            [value]="settings().fixedOffsetSeconds"
                            (change)="setSettings({ fixedOffsetSeconds: +fixedOffset.value })"
                          />
                        </div>
                      </fieldset>
                    </fieldset>
                  </aside>
                }
                @if (playersShown()) {
                  <!-- The Players, from Joining through the last Reveal (#132). -->
                  <section aria-labelledby="players" class="panel players">
                    <h2 id="players">
                      Players
                      <span class="joined">{{ snapshot.players.length }} joined</span>
                    </h2>
                    <ul data-players>
                      @for (player of snapshot.players; track player.nickname) {
                        <li>
                          <bs-player-avatar
                            [nickname]="player.nickname"
                            [color]="player.color"
                            [online]="player.online"
                          />
                          <span class="player-text">
                            <span class="nickname">{{ player.nickname }}</span>
                            <span class="presence">
                              <i
                                aria-hidden="true"
                                data-online-dot
                                [attr.data-online]="player.online"
                              ></i>
                              {{ player.online ? 'Online' : 'Offline' }}
                            </span>
                          </span>
                          <span data-points class="points">{{ pointsLabel(player.points) }}</span>
                          <button
                            #remove
                            type="button"
                            class="pill remove"
                            [attr.aria-label]="'Remove ' + player.nickname"
                            (click)="askToRemove(player.nickname, remove)"
                          >
                            <svg
                              aria-hidden="true"
                              width="20"
                              height="20"
                              viewBox="0 0 24 24"
                              class="icon"
                            >
                              <path d="M6 6l12 12M18 6 6 18" />
                            </svg>
                          </button>
                        </li>
                      }
                    </ul>
                    @if (confirmingRemoval(); as nickname) {
                      <bs-confirm-dialog
                        [heading]="'Remove ' + nickname + '?'"
                        confirmLabel="Yes, remove"
                        [returnFocus]="removeClicked"
                        (confirmed)="removePlayer(nickname)"
                        (cancelled)="confirmingRemoval.set(undefined)"
                      >
                        Their phone goes back to the join screen. Joining again makes them a new
                        Player with no points.
                      </bs-confirm-dialog>
                    }
                  </section>
                }
              </div>
            }
          }
        </div>

        <!-- One main button per phase, kept in view at the bottom of the window and run by Space. -->
        @if (mainAction(); as action) {
          <footer data-main-action class="action-bar">
            <div class="action-notes">
              @if (action.hint) {
                <p id="main-action-hint">{{ action.hint }}</p>
              }
              @if (action.warning) {
                <p data-offline-warning role="status">{{ action.warning }}</p>
              }
              @if (action.error) {
                <p role="alert" class="action-error">{{ action.error }}</p>
              }
            </div>
            <button
              type="button"
              class="main-button"
              aria-keyshortcuts="Space"
              [disabled]="action.disabled"
              [attr.aria-describedby]="action.hint ? 'main-action-hint' : null"
              (click)="action.run()"
            >
              {{ action.label }}
              <kbd aria-hidden="true">Space</kbd>
            </button>
          </footer>
        }

        <!-- Only while End Session applies: the confirm goes if the phase moves on. -->
        @if (confirmingEnd() && moreMenu() === 'endSession') {
          <bs-confirm-dialog
            heading="End the Session?"
            confirmLabel="Yes, end it"
            [returnFocus]="moreButton()?.nativeElement"
            (confirmed)="endSession()"
            (cancelled)="confirmingEnd.set(false)"
          >
            It reveals the current Round first, then only Final results are left.
          </bs-confirm-dialog>
        }
      }
    </div>
  `,
  styleUrls: [
    './host-shared.css',
    './host-setup.css',
    './host-round.css',
    './host-joining.css',
    './host-players.css',
    './host-reveal.css',
    './host-results.css',
  ],
  styles: `
    /*
     * The Host Console's frame (#127), from the "Host: …" artboards: a header bar, a main column
     * with a right-hand one that stacks below it in a narrow window, and the main button's bar at
     * the bottom of the window. It fills the window and scrolls inside it.
     */
    .console {
      --stage: #14052e;
      --bar: #1a0838;
      --line: #2e1a5c;
      --edge: #4a2f86;
      --muted: #c9bbf2;
      --yellow: #ffd23f;
      --coral: #ff6b5b;
      --coral-text: #ff8f83;
      --raised: #24104a;
      --tint: rgb(255 255 255 / 8%);
      --pink: #ff2e93;
      --cyan: #1fe5ff;
      --lime: #b6ff3b;
      --violet: #a98bff;
      --orange: #ff8a3d;
      /* What is picked or on: the Settings button, a Playlist card, a start position. */
      --yellow-tint: rgb(255 210 63 / 12%);
      --display: 'Unbounded Variable', Unbounded, system-ui, sans-serif;
      --body: 'Figtree Variable', Figtree, system-ui, sans-serif;
      position: fixed;
      inset: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      background: var(--stage);
      color: #fff;
      font-family: var(--body);
    }

    a {
      color: #fff;
    }

    .icon {
      flex: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px 20px;
      padding: 16px 32px;
      background: var(--bar);
      border-bottom: 1px solid var(--line);
    }

    .brand {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px 14px;
      margin-right: auto;
    }

    .wordmark {
      display: inline-block;
      font-family: var(--display);
      font-weight: 900;
      font-size: 24px;
      color: var(--pink);
      transform: skewX(-9deg);
    }

    h1 {
      margin: 0;
      font-size: 17px;
      font-weight: 800;
      color: var(--muted);
    }

    .phase {
      margin: 0;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 16px;
      border-radius: 999px;
      background: var(--tint);
      font-weight: 800;
      font-size: 15px;
    }

    .dot {
      display: block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--dot);
    }

    .volume {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      font-weight: 700;
      font-size: 15px;
      color: var(--muted);
    }

    .volume input {
      width: 140px;
      accent-color: var(--yellow);
    }

    .music {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      font-weight: 700;
      font-size: 15px;
      color: var(--muted);
    }

    .music input {
      width: 20px;
      height: 20px;
      accent-color: var(--yellow);
    }

    /* The Theme playing, beside the controls that set its sound. */
    .theme-heard {
      margin: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 280px;
      font-size: 14px;
      color: var(--muted);
    }

    .theme-heard img {
      border-radius: 6px;
    }

    .theme-title {
      font-weight: 800;
      color: #fff;
    }

    .theme-title,
    .theme-artists {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    /* The Settings button is lit while the drawer is open. */
    .settings-button[aria-expanded='true'] {
      border-color: var(--yellow);
      background: var(--yellow-tint);
    }

    .more {
      position: relative;
    }

    .more-button {
      width: 44px;
      padding: 0;
    }

    .more-button svg {
      fill: currentColor;
    }

    /* The ⋯ menu drops down from its button, right-aligned with it. */
    .menu {
      position: absolute;
      right: 0;
      top: 52px;
      z-index: 3;
      min-width: 210px;
      padding: 8px;
      border-radius: 16px;
      background: var(--raised);
      box-shadow: 0 18px 44px rgb(0 0 0 / 55%);
    }

    .menu button {
      width: 100%;
      min-height: 44px;
      padding: 0 14px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: #fff;
      font: inherit;
      font-weight: 700;
      font-size: 16px;
      text-align: left;
      cursor: pointer;
    }

    .menu button:hover {
      background: var(--tint);
    }

    .columns {
      flex: 1;
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 24px;
      padding: 28px 32px;
    }

    .main {
      flex: 999 1 560px;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }

    .side {
      flex: 1 1 320px;
      min-width: 0;
      max-width: 420px;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }

    .panel {
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 24px;
      border-radius: 24px;
      background: rgb(255 255 255 / 5%);
    }

    .banner {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 18px 22px;
      border-radius: 20px;
      background: #3a1030;
      border: 2px solid var(--coral);
      font-size: 16px;
      line-height: 1.5;
    }

    .banner p {
      margin: 0;
    }

    .banner strong {
      font-size: 18px;
      font-weight: 800;
    }

    .banner a {
      font-weight: 800;
    }

    /* The skipped-track toast, over the top of the main column, staying there as it scrolls. */
    .toast {
      position: sticky;
      top: 16px;
      z-index: 1;
      align-self: center;
      max-width: 100%;
      box-sizing: border-box;
      margin: 0;
      padding: 12px 22px;
      border-radius: 999px;
      background: var(--raised);
      border: 2px solid var(--edge);
      box-shadow: 0 18px 44px rgb(0 0 0 / 55%);
      font-weight: 700;
      font-size: 16px;
    }

    .action-bar {
      position: sticky;
      bottom: 0;
      z-index: 2;
      margin-top: auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 12px 24px;
      padding: 18px 32px;
      background: var(--bar);
      border-top: 1px solid var(--line);
    }

    .action-notes {
      flex: 1 1 240px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 16px;
      color: var(--muted);
    }

    .action-notes p {
      margin: 0;
    }

    [data-offline-warning] {
      color: #fff;
      font-weight: 700;
    }

    .action-error {
      color: var(--coral-text);
      font-weight: 700;
    }

    /* The phase's main action: a large yellow pill, with the Space key cap inside it. */
    .main-button,
    .sign-in-link {
      display: inline-flex;
      align-items: center;
      min-height: 60px;
      border-radius: 999px;
      background: var(--yellow);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 800;
      font-size: 20px;
      box-shadow: 0 0 32px rgb(255 210 63 / 35%);
    }

    .main-button {
      gap: 16px;
      padding: 0 14px 0 32px;
      border: 0;
      cursor: pointer;
    }

    .main-button kbd {
      font-family: var(--body);
      font-weight: 800;
      font-size: 13px;
      padding: 6px 10px;
      border-radius: 8px;
      background: rgb(20 5 46 / 16%);
    }

    .main-button:disabled {
      background: #3a2468;
      color: #b3a3e0;
      box-shadow: none;
      cursor: not-allowed;
    }

    @media (max-width: 600px) {
      .bar,
      .columns,
      .action-bar {
        padding-inline: 16px;
      }
    }

    /* Setup, signed out (#130): a centred block under bouncing equaliser bars. */
    .main:has(> .sign-in) {
      align-self: stretch;
      justify-content: center;
    }

    .sign-in {
      align-self: center;
      width: 100%;
      max-width: 560px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 24px;
      padding: 28px 0;
      text-align: center;
    }

    .sign-in p {
      margin: 0;
    }

    .equaliser {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 72px;
    }

    .equaliser i {
      display: block;
      width: 12px;
      height: 100%;
      border-radius: 6px;
    }

    @media (prefers-reduced-motion: no-preference) {
      .equaliser i {
        animation: equalise 0.5s ease-in-out infinite;
      }
    }

    @keyframes equalise {
      0%,
      100% {
        transform: scaleY(0.3);
      }
      50% {
        transform: scaleY(1);
      }
    }

    .sign-in h2 {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: 56px;
      line-height: 1.05;
      transform: skewX(-9deg);
    }

    .sign-in .lead {
      font-size: 20px;
      line-height: 1.5;
      color: var(--muted);
    }

    .sign-in-error {
      font-size: 17px;
      font-weight: 700;
      color: var(--coral-text);
    }

    /* The main action while signed out: a link drawn as the main button's yellow pill. */
    .sign-in-link {
      padding: 0 36px;
      text-decoration: none;
    }

    .sign-in .premium {
      font-size: 15px;
      color: #9c8bcb;
    }
  `,
})
export default class HostPage {
  protected readonly session = injectSession('host');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  /** The colour of the dot beside the phase in the header, as the artboards show it. */
  protected readonly phaseDot = computed(() => {
    const phase = this.snapshot()?.phase;
    return phase ? PHASE_DOTS[phase] : 'var(--muted)';
  });
  /**
   * What the ⋯ menu offers, if the phase has it: Back to Setup in Joining, End Session from the
   * first Round until no Round is left to play.
   */
  protected readonly moreMenu = computed((): 'backToSetup' | 'endSession' | null => {
    switch (this.snapshot()?.phase) {
      case 'joining':
        return 'backToSetup';
      case 'round':
        return 'endSession';
      case 'reveal':
      case 'voided':
        return this.onlyResultsLeft() ? null : 'endSession';
      default:
        return null;
    }
  });
  /** The ⋯ button, where focus goes back once the End Session confirm closes. */
  protected readonly moreButton = viewChild<ElementRef<HTMLButtonElement>>('moreButton');
  /** Whether the ⋯ menu is open: it closes whenever the phase changes, and on Esc. */
  protected readonly menuOpen = linkedSignal({
    // A computed source, so a snapshot of the same phase leaves the menu as it is.
    source: computed(() => this.snapshot()?.phase),
    computation: () => false,
  });
  protected readonly countdown = injectCountdown(this.snapshot);
  protected readonly startRoundError = signal<string | undefined>(undefined);
  /** Whether the Host is signed out of Spotify: the settings drawer waits until they sign in. */
  protected readonly signedOut = computed(() => this.snapshot()?.signIn.status === 'signedOut');
  /**
   * Whether the Host has the settings drawer open, which `drawerShown` then gates on signing in:
   * it opens on arriving in Setup signed in, beside the Playlist picker, and closes on leaving it;
   * otherwise it stays as the Host leaves it, and closes on Esc.
   */
  protected readonly settingsOpen = linkedSignal({
    source: computed(() => this.snapshot()?.phase === 'setup' && !this.signedOut()),
    computation: (inSetupSignedIn) => inSetupSignedIn,
  });
  /** Whether the settings drawer shows: never while the Host is signed out. */
  protected readonly drawerShown = computed(() => this.settingsOpen() && !this.signedOut());
  /** The sign-in's decorative equaliser: each bar's colour and where in its bounce it starts. */
  protected readonly equaliserBars = EQUALISER_BARS;
  /**
   * The Round whose music this page has to resume: the one already playing when the page opened,
   * since a refresh leaves the page silent while the Round runs on. It goes once the Host resumes
   * it or the Round ends; a Round started from this page plays here already.
   */
  protected readonly roundToResume = signal<number | null>(null);
  /** The toast naming the last track skipped because it failed to play, while it shows. */
  protected readonly skippedToast = signal<string | null>(null);
  /** Whether the Host is asked to confirm *End Session*: Esc or Cancel keeps the Session going. */
  protected readonly confirmingEnd = signal(false);
  /** Why the server refused *Final results*, shown beside the button. */
  protected readonly resultsError = signal<string | undefined>(undefined);
  /** Whether a *Final results* click awaits the server: the button stays disabled meanwhile. */
  protected readonly showingResults = signal(false);
  /**
   * Whether the Host is asked to confirm *Void Round*: Esc or Cancel keeps the Round going. A confirm
   * still open when the Round ends goes with it, so the next Round asks again.
   */
  protected readonly confirmingVoid = linkedSignal({
    source: computed(() => `${this.snapshot()?.phase} ${this.snapshot()?.round?.number}`),
    computation: () => false,
  });
  /**
   * The Nickname of the Player the Host is asked to confirm removing, if any: it goes once that
   * Player is no longer listed, or the Players panel no longer shows.
   */
  protected readonly confirmingRemoval = linkedSignal<string[], string | undefined>({
    source: () =>
      this.playersShown() ? (this.snapshot()?.players.map(({ nickname }) => nickname) ?? []) : [],
    computation: (nicknames, previous) =>
      previous?.value !== undefined && nicknames.includes(previous.value)
        ? previous.value
        : undefined,
  });
  /**
   * The final Standings' rows, each with the Player's neon colour and initial; ranks 1–3, shared
   * ranks included, stand on the podium.
   */
  protected readonly standingLines = computed(() => {
    const snapshot = this.snapshot();
    const colors = new Map(snapshot?.players.map(({ nickname, color }) => [nickname, color]));
    return (snapshot?.standings ?? []).map((standing) => ({
      ...standing,
      color: colors.get(standing.nickname),
      initial: initialOf(standing.nickname),
      podium: onPodium(standing.rank),
    }));
  });
  /**
   * Whether no Round is left to play at a Reveal or after a voided Round, so it offers only
   * *Final results*.
   */
  protected readonly onlyResultsLeft = computed(() => {
    const snapshot = this.snapshot();
    return !!snapshot && isAfterRound(snapshot.phase) && snapshot.tracksLeft === 0;
  });
  /** Whether the Round on has not opened yet, its track never having played: it waits for the music. */
  protected readonly roundWaitsForMusic = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.phase === 'round' && snapshot.round?.roundEndsAt === null;
  });
  /**
   * Whether the Players panel shows: from Joining through the last Reveal, once a Player has joined;
   * never at Setup or at the Results.
   */
  protected readonly playersShown = computed(() => {
    const snapshot = this.snapshot();
    return (
      !!snapshot &&
      snapshot.phase !== 'setup' &&
      snapshot.phase !== 'results' &&
      snapshot.players.length > 0
    );
  });
  /** Whether every joined Player is offline: the Round may still start, with a warning. */
  protected readonly everyoneOffline = computed(() => {
    const players = this.snapshot()?.players ?? [];
    return players.length > 0 && players.every(({ online }) => !online);
  });
  /** The Remove button the Host last clicked, where focus goes back once its confirm closes. */
  protected removeClicked?: HTMLButtonElement;
  /** Whether the ⋯ menu or a confirm is open: Space then runs nothing, and Esc closes it. */
  private readonly confirming = computed(
    () =>
      this.menuOpen() ||
      this.confirmingEnd() ||
      this.confirmingVoid() ||
      this.confirmingRemoval() !== undefined,
  );
  /** The phase's main button: what the Host clicks, or presses Space for, to move the Session on. */
  protected readonly mainAction = computed((): MainAction | null => {
    const snapshot = this.snapshot();
    switch (snapshot?.phase) {
      case undefined:
        return null;
      case 'setup':
        if (snapshot.signIn.status === 'signedOut') return null;
        return {
          label: 'Start Session',
          disabled: !this.canStart(),
          run: () => this.startSession(),
        };
      case 'joining':
        // Only tracks failing to play leave Joining with none: a Skip keeps the last one.
        if (snapshot.tracksLeft === 0) {
          return {
            label: 'Start Round',
            disabled: true,
            hint: 'No track is left to play: go back to Setup to pick a Playlist.',
            run: () => undefined,
          };
        }
        if (snapshot.players.length === 0) {
          return {
            label: 'Start Round',
            disabled: true,
            hint: 'Waiting for a Player to join.',
            run: () => undefined,
          };
        }
        return this.startRoundAction();
      case 'round':
        return {
          label: 'End Round early',
          disabled: false,
          run: () => this.session.send({ type: 'endRound' }),
        };
      case 'reveal':
      case 'voided':
        if (this.onlyResultsLeft()) {
          return {
            label: 'Final results',
            disabled: this.showingResults(),
            error: this.resultsError(),
            run: () => void this.showResults(),
          };
        }
        return this.startRoundAction();
      case 'results':
        return {
          label: 'New Session',
          disabled: false,
          run: () => this.session.send({ type: 'newSession' }),
        };
    }
  });
  protected readonly audio = inject(HOST_AUDIO);
  /** Whether *Reconnect* is readying Spotify here, before the server tries the music source. */
  protected readonly readyingAudio = signal(false);
  /**
   * Where the Host Console plays Spotify: at 127.0.0.1, a secure context Spotify accepts, on this
   * page's port (ADR 0002).
   */
  protected readonly hostConsoleAddress = `http://127.0.0.1${location.port ? `:${location.port}` : ''}/host`;
  /**
   * The volume of the track and the Themes, from 0 to 100: full on a first visit, then as the Host
   * last left it.
   */
  protected readonly volume = signal(storedVolume());
  /** Whether the Themes play: on at first, then as the Host last left the Music toggle. */
  protected readonly music = signal(loadHostPreferences().music !== false);
  /** Where the Results play out: the Results Theme here, unless the Host turned the music off. */
  protected readonly resultsNote = computed(() =>
    this.music()
      ? 'The Results Theme plays on this laptop. The podium is on the TV.'
      : 'The podium is on the TV.',
  );
  protected readonly themes = new ThemePlayback(this.audio, inject(THEME_FILES));
  /** The Theme the Session is at, by `PHASE_THEMES`: none once another tab took this one over. */
  private readonly themeCue = computed(
    (): ThemeCue | null => {
      if (this.session.closedMessage()) return null;
      const snapshot = this.snapshot();
      const theme = snapshot && PHASE_THEMES[snapshot.phase];
      if (!theme) return null;
      // Each Reveal's Theme is a play of its own; the other Themes play once per phase.
      const key = theme === 'reveal' ? `reveal:${snapshot.round?.number}` : theme;
      return { theme, trackId: snapshot.themeTracks[theme], key };
    },
    { equal: (a, b) => a?.key === b?.key && a?.trackId === b?.trackId },
  );

  /**
   * The snapshot a *Start Round* went unanswered at, as the connection dropped: the next one tells
   * whether the Round started. `null` while none did.
   */
  private readonly unansweredStart = signal<HostSnapshot | null>(null);

  protected readonly coverColours = coverColours;

  protected readonly listedPlaylists = computed(() => {
    const playlists = this.snapshot()?.playlists;
    return playlists?.status === 'listed' ? playlists.playlists : [];
  });

  protected readonly playlistsError = computed(() => {
    const playlists = this.snapshot()?.playlists;
    return playlists?.status === 'failed' ? playlists.error : '';
  });

  /** Start Session needs a loaded Playlist with at least one track to play. */
  protected readonly canStart = computed(() => {
    const playlist = this.snapshot()?.playlist;
    return playlist?.status === 'loaded' && playlist.loadedCount > 0;
  });

  protected readonly guessFields = GUESS_FIELDS;
  protected readonly fieldNames = GUESS_FIELD_NAMES;
  protected readonly label = guessLabel;
  protected readonly pointsLabel = pointsLabel;
  protected readonly pointsWon = pointsWon;
  /**
   * Every Player's Guesses in the current Round, in join order, each with what the Player's avatar
   * shows: their neon color, grey while they are offline or no longer listed.
   */
  protected readonly guesses = computed(() => {
    const snapshot = this.snapshot();
    const players = new Map(snapshot?.players.map((player) => [player.nickname, player]));
    return (snapshot?.round?.guesses ?? []).map((guesses) => {
      const player = players.get(guesses.nickname);
      return {
        ...guesses,
        avatar: { color: player?.color ?? null, online: player?.online ?? false },
      };
    });
  });
  protected readonly maxPlaylistLinkLength = MAX_PLAYLIST_LINK_LENGTH;
  protected readonly roundLengthLimits = ROUND_LENGTH_SECONDS;
  protected readonly fixedOffsetLimits = FIXED_OFFSET_SECONDS;
  protected readonly startPositions = START_POSITIONS;
  protected readonly startPositionLabels: Record<StartPosition, string> = {
    start: 'From the start',
    fixed: 'Fixed offset',
    random: `Random, ${percent(RANDOM_START_FRACTION.min)}–${percent(RANDOM_START_FRACTION.max)}% in`,
  };
  protected readonly settings = computed(() => this.snapshot()?.settings ?? DEFAULT_ROUND_SETTINGS);

  /** The last settings, to restore on the first snapshot if the server's Session is fresh. */
  private settingsToRestore = loadHostPreferences().settings;
  /** The last Playlist, to pick once it is listed in a fresh Session. */
  private playlistToRestore = loadHostPreferences().playlistId;

  constructor() {
    keepScreenAwake();

    // Spotify failing here mid-Session stops the music as a failure the server sees would.
    this.audio.onStop((reason) => this.session.send({ type: 'musicStopped', reason }));

    // The slider runs from 0 to 100; the track and the Themes take 0 to 1.
    effect(() => {
      const volume = this.volume() / 100;
      this.audio.setVolume(volume);
      this.themes.setVolume(volume);
    });

    inject(DestroyRef).onDestroy(() => this.themes.stop());
    effect(() => this.themes.setCue(this.themeCue()));
    effect(() => this.themes.setEnabled(this.music()));
    // Play the Theme again after an unanswered Start Round only once a snapshot shows where the
    // Session is: the Round may have started, and its track with it. It runs after the cue is set.
    effect(() => {
      const unanswered = this.unansweredStart();
      if (!unanswered || this.snapshot() === unanswered) return;
      this.unansweredStart.set(null);
      untracked(() => this.themes.resume());
    });

    // Offer to resume the music when the first snapshot finds a Round playing: this page just opened
    // on it, silent. Read on every snapshot, so a Round started here later is never offered. A
    // plain effect rather than a linkedSignal: one is computed only when read, and the template
    // reads it only mid-Round, so it would miss the snapshots before. It runs before the playing
    // report below, which waits for the resume.
    let firstSnapshot = true;
    effect(() => {
      const snapshot = this.snapshot();
      if (!snapshot) return;
      const playing = snapshot.phase === 'round' ? (snapshot.round?.number ?? null) : null;
      untracked(() => {
        if (firstSnapshot) this.roundToResume.set(playing);
        else if (this.roundToResume() !== playing) this.roundToResume.set(null);
        firstSnapshot = false;
      });
    });

    // Report each track the server tries for a Round playing once, when the audio starts it: the
    // server starts the timer then. A Round tries the next track in its place when one fails, and
    // the Round after a voided one takes its number, so a wait is for one track of one Round.
    let waitKey: string | null = null;
    // Which wait is current: only it may report, so a track the server skipped, or the track of a
    // Round that ended, never starts the timer of the next.
    let currentWait = 0;
    effect(() => {
      const snapshot = this.snapshot();
      const round = snapshot?.round;
      if (snapshot?.phase !== 'round' || !round) {
        waitKey = null;
        currentWait++;
        return;
      }
      if (round.roundEndsAt !== null) return;
      // A page opened mid-Round plays nothing until the Host's resume click: report from then on.
      if (this.roundToResume() === round.number) return;
      const { number, track } = round;
      const key = `${number}:${track.id}`;
      if (key === waitKey) return;
      waitKey = key;
      const wait = ++currentWait;
      // A track that fails here is left to the server, which skips it once its playback timeout passes.
      this.audio.whenPlaying(track.id).then(
        () => {
          if (wait === currentWait) {
            this.session.send({ type: 'trackPlaying', round: number, trackId: track.id });
          }
        },
        () => undefined,
      );
    });

    // Toast each track the server skipped because it failed to play, as its failure arrives, for
    // a few seconds: a later snapshot of the same failures leaves it to go away on time.
    // A page opening on earlier failures toasts none of them: only those that arrive while it is open.
    let failedCount: number | undefined;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    inject(DestroyRef).onDestroy(() => clearTimeout(toastTimer));
    effect(() => {
      const failed = this.snapshot()?.failedTracks;
      if (!failed) return;
      const grew = failedCount !== undefined && failed.length > failedCount;
      failedCount = failed.length;
      if (!grew) return;
      this.skippedToast.set(`Track “${failed[failed.length - 1].title}” couldn’t play, skipped`);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => this.skippedToast.set(null), TOAST_MS);
    });

    let askedForPlaylists = false;
    let sawFirstSnapshot = false;
    effect(() => {
      const snapshot = this.snapshot();
      if (!snapshot) return;
      this.audio.connect(snapshot.signIn);
      // A page that opens on stopped music reconnects it once, after readying its audio: the Host is
      // back from Sign in again, or reloaded the page. Music that stops while it is open waits for them.
      if (!sawFirstSnapshot && snapshot.musicStop) untracked(() => this.reconnectMusic());
      sawFirstSnapshot = true;
      if (!askedForPlaylists && snapshot.signIn.status !== 'signedOut') {
        askedForPlaylists = true;
        this.session.send({ type: 'listPlaylists' });
      }
      this.restorePreferences(snapshot);
      // Remember a Playlist only once it has loaded, so a failed pick is not restored.
      if (snapshot.playlist?.status === 'loaded') {
        saveHostPreferences({ playlistId: snapshot.playlist.id });
      }
    });
  }

  protected pickPlaylist(playlistId: string): void {
    this.session.send({ type: 'pickPlaylist', playlistId });
  }

  /** Loads the Playlist a pasted link points to: the server reads the link. */
  protected pastePlaylistLink(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const link = input.value.trim();
    if (link) this.session.send({ type: 'pickPlaylistLink', link });
  }

  /** The Music toggle: turns every Theme on or off, and remembers it for the next visit. */
  protected setMusic(music: boolean): void {
    this.music.set(music);
    saveHostPreferences({ music });
  }

  /** Sets the room's volume, from 0 to 100, and remembers it for the next visit. */
  protected setVolume(volume: number): void {
    this.volume.set(volume);
    saveHostPreferences({ volume });
  }

  /** Sends the settings with `changes` applied: they apply from the next Round. */
  protected setSettings(changes: Partial<RoundSettings>): void {
    const settings = { ...this.settings(), ...changes };
    saveHostPreferences({ settings });
    this.session.send({ type: 'setRoundSettings', settings });
  }

  protected minutesAndSeconds(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  /**
   * After a server restart the Session is back in Setup with no Playlist: the
   * first snapshot then restores the last settings, and the last Playlist once
   * it is listed. A Session that already has a Playlist is left as it is.
   */
  private restorePreferences(snapshot: HostSnapshot): void {
    if (snapshot.phase !== 'setup' || snapshot.playlist) {
      this.settingsToRestore = this.playlistToRestore = undefined;
      return;
    }
    if (this.settingsToRestore) {
      this.session.send({ type: 'setRoundSettings', settings: this.settingsToRestore });
      this.settingsToRestore = undefined;
    }
    const { playlists } = snapshot;
    if (this.playlistToRestore && playlists?.status === 'listed') {
      const playlistId = this.playlistToRestore;
      this.playlistToRestore = undefined;
      if (playlists.playlists.some(({ id }) => id === playlistId)) {
        this.session.send({ type: 'pickPlaylist', playlistId });
      }
    }
  }

  protected pickStatus(playlist: PlaylistPick): string {
    switch (playlist.status) {
      case 'loading':
        return 'Loading the Playlist…';
      case 'failed':
        return playlist.error;
      case 'loaded':
        return `${playlist.loadedCount} tracks loaded, ${playlist.skippedCount} skipped`;
    }
  }

  /**
   * The Host's first click on the page, when no button of theirs unlocked audio yet, such as after a
   * refresh: readies Spotify's player within it, and lets the Themes play.
   */
  protected unlockThemes(): void {
    if (this.themes.unlocked) return;
    this.unlockAudio();
  }

  /** Unlocks the Rounds' audio and the Themes', within a click of the Host's. */
  private unlockAudio(): void {
    this.audio.unlock();
    this.themes.unlock();
  }

  /** Unlocks audio within the Host's click, for the Lobby Theme, then opens Joining. */
  private startSession(): void {
    this.unlockAudio();
    this.session.send({ type: 'startSession' });
  }

  /**
   * Unlocks audio within the Host's click, fades the Theme out and pauses it, then starts the Round,
   * so its track never plays over a Theme. A refusal shows beside the button, and the Theme plays
   * again, as it does if the connection drops before the Round starts.
   */
  protected async startRound(): Promise<void> {
    this.audio.unlock();
    this.startRoundError.set(undefined);
    // Silenced before unlocked, so a Theme still locked never starts just to fade out.
    const silenced = this.themes.silence();
    this.themes.unlock();
    if (silenced) await silenced;
    let ack: CommandAck;
    try {
      ack = await this.session.sendWithAck({ type: 'startRound' });
    } catch {
      this.unansweredStart.set(this.snapshot() ?? null);
      return;
    }
    if (ack.ok) return;
    this.startRoundError.set(ack.error);
    this.themes.resume();
  }

  /**
   * Unlocks audio within the Host's click, then asks the server to play the Round's track here
   * again, from where it would be by now: the Round's timer never stopped.
   */
  protected resumeMusic(round: number): void {
    this.unlockAudio();
    this.roundToResume.set(null);
    this.session.send({ type: 'resumeMusic', round });
  }

  /**
   * *Reconnect*: readies Spotify here again if it stopped, then the server tries the music source
   * again, and the banner goes once it works. If it fails again, it stops the music again itself.
   */
  protected reconnectMusic(): void {
    if (this.readyingAudio()) return;
    this.readyingAudio.set(true);
    void this.audio.reconnect().then((ready) => {
      this.readyingAudio.set(false);
      if (ready) this.session.send({ type: 'reconnectMusic' });
    });
  }

  /** Goes back to Setup from Joining, unlocking the Playlist. */
  protected backToSetup(): void {
    this.menuOpen.set(false);
    this.session.send({ type: 'backToSetup' });
  }

  /**
   * Space runs the main button, unless it is disabled, a confirm is open, or a text field or another
   * control has focus and takes the key itself.
   */
  protected runMainAction(event: Event): void {
    const action = this.mainAction();
    if (!action || this.confirming() || takesSpace(event.target)) return;
    event.preventDefault();
    const held = event instanceof KeyboardEvent && event.repeat;
    if (!action.disabled && !held) action.run();
  }

  /**
   * *Start Round* once a Player has joined, warning when every Player is offline; unavailable while
   * the music is stopped.
   */
  private startRoundAction(): MainAction {
    if (this.snapshot()?.musicStop) {
      return {
        label: 'Start Round',
        disabled: true,
        hint: 'The music stopped: sign in again or reconnect first.',
        run: () => undefined,
      };
    }
    return {
      label: 'Start Round',
      disabled: false,
      warning: this.everyoneOffline()
        ? 'Every Player is offline: nobody will guess this Round.'
        : null,
      error: this.startRoundError(),
      run: () => void this.startRound(),
    };
  }

  /** Esc closes the ⋯ menu and the settings drawer, and cancels a confirm. */
  protected closeMenus(): void {
    this.menuOpen.set(false);
    this.settingsOpen.set(false);
    this.confirmingEnd.set(false);
    this.confirmingVoid.set(false);
    this.confirmingRemoval.set(undefined);
  }

  /** Voids the Round once the Host confirmed: the music stops and it scores nothing. */
  protected voidRound(): void {
    this.confirmingVoid.set(false);
    this.session.send({ type: 'voidRound' });
  }

  /**
   * Asks the Host to confirm removing the Player with `nickname`, which can't be undone; focus goes
   * back to their Remove button, `button`, if the Host cancels.
   */
  protected askToRemove(nickname: string, button: HTMLButtonElement): void {
    this.removeClicked = button;
    this.confirmingRemoval.set(nickname);
  }

  /** Removes the Player once the Host confirmed: their phone goes back to the join screen. */
  protected removePlayer(nickname: string): void {
    this.confirmingRemoval.set(undefined);
    this.session.send({ type: 'removePlayer', nickname });
  }

  /** Asks the Host to confirm *End Session*, which can't be undone. */
  protected askToEndSession(): void {
    this.menuOpen.set(false);
    this.confirmingEnd.set(true);
  }

  /**
   * Flips the Judgement of one Guess on the current Reveal: the server rescores the Round. It names
   * the Round, so a tap that crossed the next Round's start flips nothing there.
   */
  protected overrule(nickname: string, field: GuessField): void {
    const round = this.snapshot()?.round;
    if (round) this.session.send({ type: 'overruleGuess', round: round.number, nickname, field });
  }

  /** What tapping a Guess does, read out: "Overrule Alice’s Title: mark it wrong". */
  protected overruleLabel(nickname: string, field: GuessField, judgement: Judgement): string {
    const flipped = judgement === 'right' ? 'wrong' : 'right';
    return `Overrule ${nickname}’s ${GUESS_FIELD_NAMES[field]}: mark it ${flipped}`;
  }

  /** Ends the Session once the Host confirmed: the server reveals the Round playing first. */
  protected endSession(): void {
    this.confirmingEnd.set(false);
    this.session.send({ type: 'endSession' });
  }

  /**
   * Asks for the Results, unlocking audio within the Host's click, so the browser lets the Results
   * Theme play once they arrive: it waits for the Reveal Theme to fade out.
   */
  protected async showResults(): Promise<void> {
    this.unlockAudio();
    this.resultsError.set(undefined);
    this.showingResults.set(true);
    const ack = await this.session.sendWithAck({ type: 'showResults' });
    this.showingResults.set(false);
    if (!ack.ok) this.resultsError.set(ack.error);
  }
}

/** A main button: its label, why it is unavailable, a warning, a refusal, and what it does. */
interface MainAction {
  label: string;
  disabled: boolean;
  hint?: string | null;
  warning?: string | null;
  error?: string;
  run(): void;
}

/** Whether `target` is a control that handles Space itself: a field types it, a button clicks. */
function takesSpace(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, button, a[href], [contenteditable]') !== null
  );
}

/** The volume the Host last left, from 0 to 100, or full if none readable is stored. */
function storedVolume(): number {
  const { volume } = loadHostPreferences();
  return typeof volume === 'number' && volume >= 0 && volume <= 100 ? volume : 100;
}

/** The Theme each phase plays, if any: none in Setup, in a Round, or after a voided Round. */
const PHASE_THEMES: Record<Phase, Theme | null> = {
  setup: null,
  joining: 'lobby',
  round: null,
  reveal: 'reveal',
  voided: null,
  results: 'results',
};

/** The dot beside each phase in the header: cyan, lime, pink, then yellow from the Reveal on. */
const PHASE_DOTS: Record<Phase, string> = {
  setup: 'var(--cyan)',
  joining: 'var(--lime)',
  round: 'var(--pink)',
  reveal: 'var(--yellow)',
  voided: 'var(--yellow)',
  results: 'var(--yellow)',
};

/** The sign-in's equaliser bars, from the "Host: sign in" artboard. */
const EQUALISER_BARS = (
  [
    ['var(--pink)', -0.05],
    ['var(--cyan)', -0.3],
    ['var(--yellow)', -0.15],
    ['var(--lime)', -0.4],
    ['var(--pink)', -0.1],
    ['var(--cyan)', -0.35],
    ['var(--yellow)', -0.2],
    ['var(--lime)', -0.45],
    ['var(--pink)', 0],
    ['var(--cyan)', -0.25],
    ['var(--yellow)', -0.12],
    ['var(--lime)', -0.38],
  ] as const
).map(([color, delay]) => ({ color, delay: `${delay}s` }));

/** The colours a Playlist's cover tile is drawn from: the redesign's neons, as the artboard's. */
/**
 * The colours a Playlist's cover tile is drawn from: the redesign's neons, leaving out pink and
 * cyan, which mean only Title and Artist.
 */
const COVER_COLOURS = ['var(--yellow)', 'var(--lime)', 'var(--violet)', 'var(--orange)'];

/** The cover tile of a Playlist the Host can't pick: greys. */
const UNAVAILABLE_COVER: Cover = { back: '#3a2468', disc: '#6b54a8' };

/** A Playlist's cover tile: a square of one colour with a disc of another in its corner. */
interface Cover {
  back: string;
  disc: string;
}

/** A Playlist's cover tile: the same colours for the same Playlist every time, never one colour twice. */
function coverColours({ id, unavailableReason }: PlaylistSummary): Cover {
  if (unavailableReason !== null) return UNAVAILABLE_COVER;
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const count = COVER_COLOURS.length;
  const back = hash % count;
  // The disc is 1 to count - 1 colours on from the square's, so never the same one.
  const step = 1 + (Math.floor(hash / count) % (count - 1));
  return { back: COVER_COLOURS[back], disc: COVER_COLOURS[(back + step) % count] };
}

/** How long the toast for a skipped track shows. */
const TOAST_MS = 6_000;

function percent(fraction: number): number {
  return Math.round(fraction * 100);
}
