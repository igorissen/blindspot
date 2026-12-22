import { Component, computed, effect, signal } from '@angular/core';
import type { PlaylistPick } from '@blindspot/shared';
import { phaseLabel } from '../session/phase-label';
import { injectSession } from '../session/session-socket';

/**
 * The Host Console, opened on the Host's laptop at 127.0.0.1: Setup signs the
 * Host in to the music source if it needs it, picks the Playlist and starts the Session.
 */
@Component({
  selector: 'bs-host-page',
  template: `
    <h1>Host Console</h1>
    <p data-phase>{{ phase() }}</p>

    @if (snapshot(); as snapshot) {
      @switch (snapshot.phase) {
        @case ('setup') {
          @if (snapshot.signIn.status === 'signedOut') {
            <section aria-labelledby="sign-in">
              <h2 id="sign-in">Sign in</h2>
              @if (snapshot.signIn.error; as error) {
                <p role="alert">{{ error }}</p>
              }
              <p>Blindspot plays the music from your own Spotify Playlists.</p>
              <a href="/login">Sign in to Spotify</a>
            </section>
          } @else {
            <section aria-labelledby="pick-playlist">
              <h2 id="pick-playlist">Pick a Playlist</h2>
              @switch (snapshot.playlists?.status) {
                @case ('loading') {
                  <p>Loading your Playlists…</p>
                }
                @case ('failed') {
                  <p role="alert">{{ playlistsError() }}</p>
                }
                @case ('listed') {
                  <ul>
                    @for (playlist of listedPlaylists(); track playlist.id) {
                      <li>
                        <button
                          type="button"
                          [attr.aria-pressed]="snapshot.playlist?.id === playlist.id"
                          (click)="session.send({ type: 'pickPlaylist', playlistId: playlist.id })"
                        >
                          {{ playlist.name }} · {{ playlist.itemCount }} items
                        </button>
                      </li>
                    }
                  </ul>
                }
              }
              @if (snapshot.playlist; as picked) {
                <p data-playlist-status [attr.role]="picked.status === 'failed' ? 'alert' : null">
                  {{ pickStatus(picked) }}
                </p>
              }
              <button
                type="button"
                [disabled]="!canStart()"
                (click)="session.send({ type: 'startSession' })"
              >
                Start Session
              </button>
            </section>
          }
        }
        @case ('joining') {
          <section aria-labelledby="joining">
            <h2 id="joining">Joining</h2>
            @if (snapshot.playlist; as picked) {
              @if (picked.status === 'loaded') {
                <p>{{ picked.name }} · {{ picked.loadedCount }} tracks, locked</p>
              }
            }
            <div>
              <button
                type="button"
                aria-label="More"
                aria-haspopup="menu"
                [attr.aria-expanded]="menuOpen()"
                (click)="menuOpen.set(!menuOpen())"
              >
                ⋯
              </button>
              @if (menuOpen()) {
                <div role="menu">
                  <button type="button" role="menuitem" (click)="backToSetup()">
                    Back to Setup
                  </button>
                </div>
              }
            </div>
          </section>
        }
      }
    }
  `,
})
export default class HostPage {
  protected readonly session = injectSession('host');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  protected readonly menuOpen = signal(false);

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

  constructor() {
    let askedForPlaylists = false;
    effect(() => {
      const signIn = this.snapshot()?.signIn;
      if (askedForPlaylists || !signIn || signIn.status === 'signedOut') return;
      askedForPlaylists = true;
      this.session.send({ type: 'listPlaylists' });
    });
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

  protected backToSetup(): void {
    this.menuOpen.set(false);
    this.session.send({ type: 'backToSetup' });
  }
}
