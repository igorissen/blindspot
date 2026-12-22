import { Directive, ElementRef, type OnInit, inject, input } from '@angular/core';

/** The beat interval at 120 BPM, in milliseconds: one beat every half second. */
export const BEAT_MS = 60_000 / 120;

/**
 * Puts an element's CSS animation on the server's 120 BPM beat. It sets a
 * negative `animation-delay` once, when the element is created, so the
 * animation's phase matches the server's clock from then on. Setting it again
 * on a later snapshot would shift a running animation off the beat.
 */
@Directive({ selector: '[bsOnBeat]' })
export class OnBeat implements OnInit {
  /** The server's clock minus this browser's, in milliseconds, from the latest snapshot. */
  readonly clockOffset = input.required<number>({ alias: 'bsOnBeat' });
  /** How many beats later than the downbeat this element's animation starts. */
  readonly beatOffset = input(0);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  ngOnInit(): void {
    const serverNow = Date.now() + this.clockOffset();
    const delay = this.beatOffset() * BEAT_MS - (serverNow % (2 * BEAT_MS));
    this.element.nativeElement.style.animationDelay = `${delay}ms`;
  }
}
