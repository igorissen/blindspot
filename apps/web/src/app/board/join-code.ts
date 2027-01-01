import { Component, effect, input, signal } from '@angular/core';
import { toDataURL } from 'qrcode';
import { OnBeat } from '../session/on-beat';

/** The QR code's pixel resolution: twice its largest on-screen size, so it stays sharp on a 4K TV. */
const QR_RESOLUTION_PX = 600;

/**
 * The Join URL as the Board shows it between Rounds: a QR code above "Scan to join" and the
 * address to type. Large in Joining, and small at the Reveal so a late Player can still join:
 * `strip` puts the words beside the QR code, for the Reveal's header strip above 6 Players.
 */
@Component({
  selector: 'bs-join-code',
  imports: [OnBeat],
  host: {
    '[class.small]': "size() !== 'large'",
    '[class.strip]': "size() === 'strip'",
  },
  template: `
    @if (qrCodeDataUrl(); as qrCode) {
      <div data-join-qr class="qr-card" [bsOnBeat]="clockOffset()">
        <img [src]="qrCode" alt="QR code to join the Session" />
      </div>
    }
    <div>
      <p class="scan">Scan to join</p>
      <p class="or-open">
        or open <span data-join-url>{{ withoutScheme(joinUrl()) }}</span>
      </p>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: calc(40 * var(--px));
    }

    :host(.small) {
      align-items: center;
      gap: calc(14 * var(--px));
      text-align: center;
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

    :host(.small) .qr-card {
      align-self: center;
      padding: calc(12 * var(--px));
      border-radius: calc(16 * var(--px));
      box-shadow:
        0 0 0 calc(5 * var(--px)) var(--pink),
        0 0 calc(30 * var(--px)) rgb(255 46 147 / 60%);
    }

    :host(.small) .qr-card img {
      width: calc(150 * var(--px));
      height: calc(150 * var(--px));
    }

    .scan {
      margin: 0;
      font-family: var(--display);
      font-weight: 800;
      font-size: calc(46 * var(--px));
    }

    .or-open {
      margin: calc(8 * var(--px)) 0 0;
      font-size: calc(30 * var(--px));
      color: var(--muted);
    }

    :host(.small) .scan {
      font-size: calc(26 * var(--px));
    }

    /* The Board draws no text below 26 canvas px at the Reveal, so it reads from across the room. */
    :host(.small) .or-open {
      margin: 0;
      font-size: calc(26 * var(--px));
    }

    /* The words on the left of the QR code, so it fits a header strip 160 canvas px tall. */
    :host(.strip) {
      flex-direction: row-reverse;
      gap: calc(24 * var(--px));
      text-align: right;
    }

    :host(.strip) .qr-card {
      padding: calc(10 * var(--px));
    }

    :host(.strip) .qr-card img {
      width: calc(116 * var(--px));
      height: calc(116 * var(--px));
    }

    /* The QR code wobbles on the 120 BPM beat, unless the OS asks for reduced motion. */
    @media (prefers-reduced-motion: no-preference) {
      .qr-card {
        animation: wobble 1s ease-in-out infinite;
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
  `,
})
export class JoinCode {
  readonly joinUrl = input.required<string>();
  /** The server's clock minus this browser's, so the QR code wobbles on the server's beat. */
  readonly clockOffset = input.required<number>();
  /** `strip` is the small QR code with its words beside it rather than below: it takes every `small` style. */
  readonly size = input<'large' | 'small' | 'strip'>('large');
  protected readonly qrCodeDataUrl = signal<string | undefined>(undefined);

  constructor() {
    // Generate the QR code once per distinct join URL, not on every snapshot.
    effect(() => {
      toDataURL(this.joinUrl(), { margin: 2, width: QR_RESOLUTION_PX }).then(
        (url) => this.qrCodeDataUrl.set(url),
        () => this.qrCodeDataUrl.set(undefined),
      );
    });
  }

  /** The join URL as a Player would type it: without `http://`. */
  protected withoutScheme(url: string): string {
    return url.replace(/^https?:\/\//, '');
  }
}
