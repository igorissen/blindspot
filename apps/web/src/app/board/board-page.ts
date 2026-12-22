import { Component, computed, effect, signal } from '@angular/core';
import { PLAYER_COLORS } from '@blindspot/shared';
import { toDataURL } from 'qrcode';
import { phaseLabel } from '../session/phase-label';
import { injectSession } from '../session/session-socket';
import { OnBeat } from './on-beat';

/** The QR code's pixel resolution: twice its largest on-screen size, so it stays sharp on a 4K TV. */
const QR_RESOLUTION_PX = 600;

/** The dance floor's tiles, each in a Player color and flashing on its own beat. */
const FLOOR_TILES = Array.from({ length: 32 }, (_, index) => ({
  color: PLAYER_COLORS[(index * 7) % 6],
  beatOffset: (index * 3) % 2,
}));

/**
 * The Board, the shared display on the TV, laid out as the "Stage" of the
 * dance-party canvas (#13). In Joining it shows a QR code for the join URL
 * and each joined Player's avatar in their neon color. Everything moves on the
 * 120 BPM beat, and nothing moves when the OS asks for reduced motion.
 */
@Component({
  selector: 'bs-board-page',
  imports: [OnBeat],
  template: `
    <div class="stage">
      <h1 class="visually-hidden">Board</h1>
      <div aria-hidden="true" class="beam beam-pink" [bsOnBeat]="clockOffset()"></div>
      <div aria-hidden="true" class="beam beam-cyan" [bsOnBeat]="clockOffset()"></div>
      <div aria-hidden="true" class="floor">
        @for (tile of floorTiles; track $index) {
          <div
            class="tile"
            [style.background]="tile.color"
            [bsOnBeat]="clockOffset()"
            [beatOffset]="tile.beatOffset"
          ></div>
        }
      </div>

      @if (session.closedMessage(); as message) {
        <p role="alert" class="closed">{{ message }}</p>
      } @else if (snapshot()?.phase === 'joining') {
        @let joining = snapshot()!;
        <p data-phase class="visually-hidden">{{ phase() }}</p>
        <div class="lobby">
          <div class="join">
            <p aria-hidden="true" class="title" [bsOnBeat]="clockOffset()">BLIND<br />SPOT</p>
            @if (qrCodeDataUrl(); as qrCode) {
              <div data-join-qr class="qr-card" [bsOnBeat]="clockOffset()">
                <img [src]="qrCode" alt="QR code to join the Session" />
              </div>
            }
            <div>
              <p class="scan">Scan to join</p>
              <p class="or-open">
                or open <span data-join-url>{{ withoutScheme(joining.joinUrl) }}</span>
              </p>
            </div>
          </div>

          <div class="players-in">
            <p class="count">{{ playerCount(joining.players.length) }}</p>
            <ul class="players" aria-label="Players">
              @for (player of joining.players; track player.nickname; let index = $index) {
                <li class="player">
                  <span
                    aria-hidden="true"
                    data-player-avatar
                    class="avatar"
                    [style.--avatar-color]="player.color"
                    [bsOnBeat]="clockOffset()"
                    [beatOffset]="index % 2"
                    >{{ initials(player.nickname) }}</span
                  >
                  <span class="nickname">{{ player.nickname }}</span>
                </li>
              }
            </ul>
            <p class="hint">The Host starts the first Round when everyone is in.</p>
          </div>
        </div>
      } @else {
        <div class="idle">
          <p aria-hidden="true" class="title" [bsOnBeat]="clockOffset()">BLIND<br />SPOT</p>
          <p data-phase class="phase">{{ phase() }}</p>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      /* One canvas pixel: the Stage is drawn at 1920×1080 and scales to fit the screen. */
      --px: min(100vw / 1920, 100vh / 1080);
      --stage: #14052e;
      --muted: #c9bbf2;
      --pink: #ff2e93;
      --cyan: #1fe5ff;
      --display: 'Unbounded Variable', Unbounded, system-ui, sans-serif;
      display: block;
    }

    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .stage {
      position: fixed;
      inset: 0;
      overflow: hidden;
      background: var(--stage);
      color: #fff;
      font-family: 'Figtree Variable', Figtree, system-ui, sans-serif;
    }

    .beam {
      position: absolute;
      top: calc(-200 * var(--px));
      width: calc(260 * var(--px));
      height: calc(1300 * var(--px));
      transform-origin: 50% 0;
      filter: blur(calc(30 * var(--px)));
    }

    .beam-pink {
      left: calc(380 * var(--px));
      background: linear-gradient(180deg, rgb(255 46 147 / 55%), rgb(255 46 147 / 0%));
    }

    .beam-cyan {
      left: calc(1300 * var(--px));
      background: linear-gradient(180deg, rgb(31 229 255 / 50%), rgb(31 229 255 / 0%));
    }

    .floor {
      position: absolute;
      inset: auto 0 0;
      height: calc(200 * var(--px));
      display: grid;
      grid-template-columns: repeat(16, minmax(0, 1fr));
      gap: calc(6 * var(--px));
      padding: 0 calc(6 * var(--px));
      transform: perspective(calc(600 * var(--px))) rotateX(55deg);
      transform-origin: 50% 100%;
    }

    .tile {
      border-radius: calc(4 * var(--px));
      opacity: 0.4;
    }

    .title {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(104 * var(--px));
      line-height: 0.9;
      letter-spacing: -0.03em;
      transform: skewX(-9deg);
      text-shadow:
        calc(6 * var(--px)) calc(6 * var(--px)) 0 var(--cyan),
        calc(-5 * var(--px)) calc(-4 * var(--px)) 0 var(--pink);
    }

    .lobby {
      position: relative;
      height: 100%;
      box-sizing: border-box;
      padding: calc(90 * var(--px)) calc(110 * var(--px)) calc(230 * var(--px));
      display: grid;
      grid-template-columns: calc(620 * var(--px)) minmax(0, 1fr);
      gap: calc(110 * var(--px));
    }

    .join {
      display: flex;
      flex-direction: column;
      gap: calc(40 * var(--px));
    }

    .qr-card {
      align-self: flex-start;
      padding: calc(26 * var(--px));
      background: #fff;
      border-radius: calc(28 * var(--px));
      box-shadow:
        0 0 0 calc(8 * var(--px)) var(--pink),
        0 0 calc(60 * var(--px)) rgb(255 46 147 / 70%);
    }

    .qr-card img {
      display: block;
      width: calc(300 * var(--px));
      height: calc(300 * var(--px));
    }

    .scan,
    .count {
      margin: 0;
      font-family: var(--display);
      font-weight: 800;
    }

    .scan {
      font-size: calc(46 * var(--px));
    }

    .or-open {
      margin: calc(8 * var(--px)) 0 0;
      font-size: calc(30 * var(--px));
      color: var(--muted);
    }

    .players-in {
      display: flex;
      flex-direction: column;
      gap: calc(46 * var(--px));
      padding-top: calc(20 * var(--px));
    }

    .count {
      font-size: calc(72 * var(--px));
      transform: skewX(-9deg);
    }

    .players {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: calc(44 * var(--px)) calc(30 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .player {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: calc(16 * var(--px));
    }

    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      width: calc(150 * var(--px));
      height: calc(150 * var(--px));
      border-radius: 50%;
      background: var(--avatar-color);
      box-shadow: 0 0 calc(40 * var(--px)) var(--avatar-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(64 * var(--px));
    }

    .nickname {
      font-size: calc(38 * var(--px));
      font-weight: 800;
    }

    .hint {
      margin: auto 0 0;
      font-size: calc(32 * var(--px));
      color: var(--muted);
    }

    .idle,
    .closed {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: calc(40 * var(--px));
      height: 100%;
      margin: 0;
      font-size: calc(46 * var(--px));
    }

    .phase {
      margin: 0;
      font-size: calc(46 * var(--px));
      color: var(--muted);
    }

    /*
     * Every animation runs on the 120 BPM beat: one beat is 0.5 s, and the
     * bsOnBeat directive lines each one up with the server's clock. None runs
     * unless the OS allows motion.
     */
    @media (prefers-reduced-motion: no-preference) {
      .beam-pink {
        animation: beam 4s ease-in-out infinite;
      }

      .beam-cyan {
        animation: beam 4s ease-in-out infinite reverse;
      }

      .tile {
        animation: tile 1s ease-in-out infinite;
      }

      .title {
        animation: beat 0.5s ease-out infinite;
      }

      .qr-card {
        animation: wobble 1s ease-in-out infinite;
      }

      .avatar {
        animation: bob 1s ease-in-out infinite;
      }
    }

    @keyframes beam {
      0%,
      100% {
        transform: rotate(-18deg);
      }
      50% {
        transform: rotate(18deg);
      }
    }

    @keyframes tile {
      0%,
      100% {
        opacity: 0.12;
      }
      50% {
        opacity: 0.75;
      }
    }

    @keyframes beat {
      0%,
      100% {
        transform: skewX(-9deg) scale(1);
      }
      12% {
        transform: skewX(-9deg) scale(1.04);
      }
    }

    @keyframes wobble {
      0%,
      100% {
        transform: rotate(-4deg);
      }
      50% {
        transform: rotate(-1deg);
      }
    }

    @keyframes bob {
      0%,
      100% {
        transform: translateY(0);
      }
      50% {
        transform: translateY(calc(-10 * var(--px)));
      }
    }
  `,
})
export default class BoardPage {
  protected readonly session = injectSession('board');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  protected readonly qrCodeDataUrl = signal<string | undefined>(undefined);
  protected readonly floorTiles = FLOOR_TILES;
  /** The server's clock minus this browser's, so animations follow the server's beat. */
  protected readonly clockOffset = computed(() => {
    const snapshot = this.snapshot();
    return snapshot ? snapshot.serverNow - Date.now() : 0;
  });
  private readonly joinUrl = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.phase === 'joining' ? snapshot.joinUrl : undefined;
  });

  constructor() {
    // Generate the QR code once per distinct join URL, not on every snapshot.
    effect(() => {
      const joinUrl = this.joinUrl();
      if (!joinUrl) return;
      toDataURL(joinUrl, { margin: 2, width: QR_RESOLUTION_PX }).then(
        (url) => this.qrCodeDataUrl.set(url),
        () => this.qrCodeDataUrl.set(undefined),
      );
    });
  }

  /** "No Players yet", "1 Player in", "6 Players in". */
  protected playerCount(count: number): string {
    if (count === 0) return 'No Players yet';
    return count === 1 ? '1 Player in' : `${count} Players in`;
  }

  /** The join URL as a Player would type it: without `http://`. */
  protected withoutScheme(url: string): string {
    return url.replace(/^https?:\/\//, '');
  }

  /** The initials for a Player's avatar: the first letter of each word, up to two. */
  protected initials(nickname: string): string {
    return nickname
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word[0])
      .join('')
      .toUpperCase();
  }
}
