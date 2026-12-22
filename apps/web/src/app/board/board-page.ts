import { Component, computed, effect, signal } from '@angular/core';
import { toDataURL } from 'qrcode';
import { phaseLabel } from '../session/phase-label';
import { injectSession } from '../session/session-socket';

/** The beat interval at 120 BPM, in milliseconds: one pulse every half second. */
const BEAT_MS = 60_000 / 120;

/**
 * The Board, the shared display on the TV. In Setup and Joining it shows
 * a QR code for the join URL and each joined Player's avatar in their neon color,
 * pulsing together on the 120 BPM beat. The pulse stops under Reduce Motion.
 */
@Component({
  selector: 'bs-board-page',
  template: `
    <h1>Board</h1>
    @if (session.closedMessage(); as message) {
      <p role="alert">{{ message }}</p>
    } @else {
      <p data-phase>{{ phase() }}</p>

      @if (snapshot(); as snapshot) {
        @if (snapshot.phase === 'setup' || snapshot.phase === 'joining') {
          <section aria-labelledby="joining" class="joining">
            <h2 id="joining">Join the Session</h2>
            <div class="join">
              @if (qrCodeDataUrl(); as qrCode) {
                <div data-join-qr class="qr-code">
                  <img [src]="qrCode" alt="QR code to join the Session" />
                </div>
              }
              <p data-join-url class="join-url">{{ snapshot.joinUrl }}</p>
            </div>
            @if (snapshot.players.length > 0) {
              <ul class="players" aria-label="Players">
                @for (player of snapshot.players; track player.nickname) {
                  <li>
                    <span
                      data-player-avatar
                      class="avatar"
                      [attr.data-color]="player.color"
                      [style.--avatar-color]="player.color"
                      [style.animation-delay]="beatDelay(snapshot.serverNow)"
                      >{{ initials(player.nickname) }}</span
                    >
                    <span class="nickname">{{ player.nickname }}</span>
                  </li>
                }
              </ul>
            }
          </section>
        }
      }
    }
  `,
  styles: `
    .joining {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2rem;
      padding: 2rem;
    }

    .join {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
    }

    .qr-code {
      padding: 1rem;
      background: white;
      border-radius: 1rem;
    }

    .qr-code img {
      display: block;
      width: 256px;
      height: 256px;
    }

    .join-url {
      font-family: monospace;
      font-size: 1.25rem;
      color: #888;
    }

    .players {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 1.5rem;
      list-style: none;
      padding: 0;
      margin: 0;
    }

    .players li {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.5rem;
    }

    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 4rem;
      height: 4rem;
      border-radius: 50%;
      background: var(--avatar-color);
      color: #000;
      font-weight: bold;
      font-size: 1.5rem;
      text-transform: uppercase;
    }

    .nickname {
      font-size: 1rem;
    }

    /*
     * Pulse on the 120 BPM beat (one pulse every 500 ms), unless the user
     * prefers reduced motion. A negative animation-delay synced to the
     * server's clock puts every avatar on the same beat.
     */
    @media (prefers-reduced-motion: no-preference) {
      .avatar {
        animation: pulse 0.5s ease-in-out infinite;
      }
    }

    @keyframes pulse {
      0%,
      100% {
        transform: scale(1);
      }
      50% {
        transform: scale(1.15);
      }
    }
  `,
})
export default class BoardPage {
  protected readonly session = injectSession('board');
  protected readonly snapshot = this.session.snapshot;
  protected readonly phase = computed(() => phaseLabel(this.snapshot()));
  protected readonly qrCodeDataUrl = signal<string | undefined>(undefined);
  private readonly joinUrl = computed(() => this.snapshot()?.joinUrl);

  constructor() {
    // Generate the QR code once per distinct join URL, not on every snapshot.
    effect(() => {
      const joinUrl = this.joinUrl();
      if (!joinUrl) return;
      toDataURL(joinUrl, { margin: 2, width: 256 }).then(
        (url) => this.qrCodeDataUrl.set(url),
        () => this.qrCodeDataUrl.set(undefined),
      );
    });
  }

  /**
   * A negative animation-delay that puts every avatar on the same beat: the
   * pulse phase derives from the server's clock, not from when each avatar
   * happened to render.
   */
  protected beatDelay(serverNow: number): string {
    return `${-(serverNow % BEAT_MS)}ms`;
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
