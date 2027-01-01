import { Component, computed, input } from '@angular/core';
import type { OwnPlayer } from '@blindspot/shared';
import { initialOf } from '../session/initial';
import { pointsLabel } from '../session/score-labels';

/**
 * The header of the Player Controller's screens once the Player has joined (#111, #112): their
 * avatar, a circle in their own neon colour with their initial, as the Board shows it, beside their
 * Nickname and their points in the Session. What a screen puts inside it, such as the Round's
 * countdown ring, comes after them, on the right. It takes the phone's theme from the Player
 * Controller's shell.
 */
@Component({
  selector: 'bs-phone-header',
  template: `
    <header class="header">
      <span
        aria-hidden="true"
        data-player-avatar
        class="avatar"
        [style.--avatar-color]="you().color"
        >{{ initial() }}</span
      >
      <p data-you class="you">
        <strong class="nickname">{{ you().nickname }}</strong>
        @if (withPoints()) {
          {{ ' ' }}<span class="points">{{ points() }}</span>
        }
      </p>
      <ng-content />
    </header>
  `,
  styles: `
    :host {
      display: block;
    }

    .header {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .avatar {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--avatar-color);
      color: var(--stage);
      font-family: var(--display);
      font-weight: 900;
      font-size: 22px;
    }

    .you {
      flex: 1;
      min-width: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
    }

    .nickname {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 800;
      font-size: 18px;
    }

    .points {
      font-size: 15px;
      color: var(--muted);
    }
  `,
})
export class PhoneHeader {
  readonly you = input.required<OwnPlayer>();
  /** Whether it shows the Player's points: the Results give them below it instead. */
  readonly withPoints = input(true);
  protected readonly initial = computed(() => initialOf(this.you().nickname));
  protected readonly points = computed(() => pointsLabel(this.you().points));
}
