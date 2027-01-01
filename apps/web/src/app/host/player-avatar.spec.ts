import { TestBed } from '@angular/core/testing';
import type { PlayerColor } from '@blindspot/shared';
import { PlayerAvatar } from './player-avatar';

describe('a Player’s avatar on the Host Console', () => {
  /** Renders the avatar of the Player with `nickname`, in `color`, online or not. */
  function avatar(nickname: string, color: PlayerColor, online: boolean): HTMLElement {
    const fixture = TestBed.createComponent(PlayerAvatar);
    fixture.componentRef.setInput('nickname', nickname);
    fixture.componentRef.setInput('color', color);
    fixture.componentRef.setInput('online', online);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('shows the Player’s initial, capitalised, on their own neon colour', () => {
    const shown = avatar('léa', '#FF2E93', true);

    expect(shown.textContent?.trim()).toBe('L');
    expect(shown.style.getPropertyValue('--avatar-color')).toBe('#FF2E93');
    expect(shown.hasAttribute('data-offline')).toBe(false);
  });

  it('greys out while the Player is offline', () => {
    const shown = avatar('Bob', '#1FE5FF', false);

    expect(shown.textContent?.trim()).toBe('B');
    expect(shown.hasAttribute('data-offline')).toBe(true);
  });

  it('is hidden from screen readers, as the Nickname beside it names the Player', () => {
    const shown = avatar('Bob', '#1FE5FF', true);

    expect(shown.getAttribute('aria-hidden')).toBe('true');
    expect(shown.hasAttribute('data-player-avatar')).toBe(true);
  });
});
