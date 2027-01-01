import { Component, computed, input } from '@angular/core';
import type { PlayerColor } from '@blindspot/shared';
import { initialOf } from '../session/initial';

/**
 * A Player's avatar on the Host Console (#132): their initial on their own neon colour, grey while
 * they are offline. Hidden from screen readers, as their Nickname always sits beside it. It is 40 px
 * across unless its row sets `--avatar-size`, and takes its fonts and colours from the Host
 * Console's frame.
 */
@Component({
  selector: 'bs-player-avatar',
  template: '{{ initial() }}',
  host: {
    'data-player-avatar': '',
    'aria-hidden': 'true',
    '[style.--avatar-color]': 'color()',
    '[attr.data-offline]': 'online() ? null : ""',
  },
  styles: `
    :host {
      --size: var(--avatar-size, 40px);
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: var(--size);
      height: var(--size);
      border-radius: 50%;
      background: var(--avatar-color, #3a2468);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: calc(var(--size) * 0.43);
    }

    :host([data-offline]) {
      background: #3a2468;
      color: var(--muted);
    }
  `,
})
export class PlayerAvatar {
  readonly nickname = input.required<string>();
  /** The Player's neon colour, or none for a Player no longer listed. */
  readonly color = input.required<PlayerColor | null>();
  readonly online = input.required<boolean>();
  protected readonly initial = computed(() => initialOf(this.nickname()));
}
