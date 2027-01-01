import { Component, computed, input } from '@angular/core';
import type { OwnPlayer } from '@blindspot/shared';
import { initialOf } from '../session/initial';
import { OnBeat } from '../session/on-beat';

/** How many equaliser bars bounce under the waiting line. */
const BAR_COUNT = 12;

/** The bars' colours, over and over from the left: the Player's own, then pink, cyan and yellow. */
const BAR_COLORS = ['you', 'pink', 'cyan', 'yellow'] as const;

/**
 * Each bar's colour and how many beats later than the downbeat it bounces: the design staggers each
 * bar 0.34 of a beat after the one before it, wrapping within the beat.
 */
const BARS = Array.from({ length: BAR_COUNT }, (_, index) => ({
  color: BAR_COLORS[index % BAR_COLORS.length],
  beatOffset: -((index * 0.34) % 1),
}));

/**
 * The Player Controller once its Player has joined and the first Round has not started, as the
 * "Phone: joined" design draws it (#114): a small BLIND SPOT wordmark, then the Player's avatar in
 * their own neon colour with their initial, "You're in" and their Nickname, the screen's only
 * heading, the line telling them to watch the TV, and equaliser bars, with the keep-screen-on tip at
 * the bottom. A blob in the Player's colour and a cyan one drift behind it. The avatar and the bars
 * move on the 120 BPM beat, the blobs slowly off it, and nothing moves under reduced motion. It takes
 * the phone's theme from the Player Controller's shell.
 */
@Component({
  selector: 'bs-phone-joined',
  imports: [OnBeat],
  host: { '[style.--avatar-color]': 'you().color' },
  template: `
    <div aria-hidden="true" class="blobs">
      <i class="blob blob-you"></i>
      <i class="blob blob-cyan"></i>
    </div>
    <div class="joined">
      <p aria-hidden="true" class="wordmark">BLIND SPOT</p>
      <div class="welcome">
        <span aria-hidden="true" data-player-avatar class="avatar" [bsOnBeat]="clockOffset()">{{
          initial()
        }}</span>
        <p data-youre-in class="youre-in">You're in</p>
        <h1 class="nickname">{{ you().nickname }}</h1>
        <p data-waiting class="waiting">
          Watch the TV. The first Round starts when the Host is ready.
        </p>
        <div aria-hidden="true" class="bars">
          @for (bar of bars; track $index) {
            <i
              [class]="'bar ' + bar.color"
              [bsOnBeat]="clockOffset()"
              [beatOffset]="bar.beatOffset"
            ></i>
          }
        </div>
      </div>
      <p class="tip">Keep your screen on so you stay in the Session.</p>
    </div>
  `,
  styles: `
    /* A column as tall as the phone's screen at least, so the welcome sits in its middle. */
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100%;
    }

    .blobs {
      position: fixed;
      inset: 0;
      overflow: hidden;
      pointer-events: none;
    }

    .blob {
      position: absolute;
      border-radius: 50%;
      filter: blur(90px);
    }

    .blob-you {
      width: 320px;
      height: 320px;
      left: -140px;
      top: 220px;
      background: var(--avatar-color);
      opacity: 0.35;
    }

    .blob-cyan {
      width: 300px;
      height: 300px;
      right: -150px;
      top: 480px;
      background: var(--artist-color);
      opacity: 0.25;
    }

    .joined {
      flex: 1;
      position: relative;
      box-sizing: border-box;
      padding: 54px 20px 28px;
      display: flex;
      flex-direction: column;
    }

    .wordmark {
      margin: 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: 20px;
      line-height: 1;
      letter-spacing: -0.02em;
      text-shadow:
        2px 2px 0 var(--artist-color),
        -1px -1px 0 var(--title-color);
      transform: skewX(-9deg);
      transform-origin: 0 50%;
    }

    .welcome {
      margin: auto 0;
      padding: 32px 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }

    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 156px;
      height: 156px;
      border-radius: 50%;
      background: var(--avatar-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: 72px;
    }

    .youre-in {
      margin: 32px 0 0;
      font-weight: 800;
      font-size: 16px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--avatar-color);
    }

    .nickname {
      max-width: 100%;
      margin: 6px 0 0;
      font-family: var(--display);
      font-weight: 900;
      font-size: 44px;
      line-height: 1.05;
      letter-spacing: -0.03em;
      overflow-wrap: anywhere;
      transform: skewX(-9deg);
    }

    .waiting {
      max-width: 320px;
      margin: 18px 0 0;
      font-size: 19px;
      line-height: 1.4;
      color: var(--muted);
    }

    .bars {
      width: 180px;
      height: 26px;
      margin-top: 28px;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .bar {
      display: block;
      flex: 1;
      height: 100%;
      border-radius: 4px;
    }

    .bar.you {
      background: var(--avatar-color);
    }

    .bar.pink {
      background: var(--title-color);
    }

    .bar.cyan {
      background: var(--artist-color);
    }

    .bar.yellow {
      background: #ffd23f;
    }

    .tip {
      margin: 0;
      font-size: 15px;
      line-height: 1.4;
      text-align: center;
      color: var(--muted);
    }

    /*
     * The avatar pulses with a glow ring and the bars bounce on the 120 BPM beat (one beat is
     * 0.5 s), lined up with the server's clock by bsOnBeat; the blobs drift slowly, off the beat.
     * None runs unless the OS allows motion.
     */
    @media (prefers-reduced-motion: no-preference) {
      .avatar {
        animation:
          beat 0.5s ease-out infinite,
          ring 0.5s ease-out infinite;
      }

      .bar {
        animation: eq 0.5s ease-in-out infinite;
      }

      .blob-you {
        animation: drift 6s ease-in-out infinite;
      }

      .blob-cyan {
        animation: drift 7s ease-in-out infinite reverse;
      }
    }

    @keyframes beat {
      0%,
      100% {
        transform: scale(1);
      }
      12% {
        transform: scale(1.06);
      }
    }

    @keyframes ring {
      from {
        box-shadow: 0 0 0 0 var(--avatar-color);
      }
      to {
        box-shadow: 0 0 0 26px transparent;
      }
    }

    @keyframes eq {
      0%,
      100% {
        transform: scaleY(0.25);
      }
      50% {
        transform: scaleY(1);
      }
    }

    @keyframes drift {
      0%,
      100% {
        transform: translate(0, 0);
      }
      50% {
        transform: translate(30px, -40px);
      }
    }
  `,
})
export class PhoneJoined {
  readonly you = input.required<OwnPlayer>();
  /** The server's clock minus this browser's, so the avatar and the bars follow the server's beat. */
  readonly clockOffset = input.required<number>();
  protected readonly initial = computed(() => initialOf(this.you().nickname));
  protected readonly bars = BARS;
}
