import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';

describe('display routes', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
  });

  it('renders the Host Console at /host', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/host');

    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Host Console');
  });

  it('renders the Board at /board', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/board');

    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Board');
  });

  it('renders the Player Controller at /play', async () => {
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/play');

    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Player Controller');
  });
});
