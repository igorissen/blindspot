import { elementThemeFiles } from './theme-files';

/** Stands in for the Themes' `<audio>` element: `play` resolves once the spec says it plays. */
class FakeAudioElement extends EventTarget {
  src = '';
  loop = false;
  muted = false;
  volume = 1;
  paused = true;
  /** Every `play` and `pause`, oldest first, with whether it was muted then. */
  readonly calls: string[] = [];
  private starting: (() => void)[] = [];

  play(): Promise<void> {
    this.calls.push(`play ${this.src}${this.muted ? ' muted' : ''}`);
    this.paused = false;
    return new Promise((resolve) => this.starting.push(resolve));
  }

  pause(): void {
    this.calls.push('pause');
    this.paused = true;
  }

  /** The browser starts what it was asked to play. */
  start(): void {
    this.starting.splice(0).forEach((resolve) => resolve());
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('the Themes’ files', () => {
  let element: FakeAudioElement;
  let files: ReturnType<typeof elementThemeFiles>;

  beforeEach(() => {
    element = new FakeAudioElement();
    files = elementThemeFiles(element as unknown as HTMLAudioElement);
  });

  it('primes the element muted within the Host’s click, then pauses it, so Safari lets it play later', async () => {
    files.prime('/themes/drumroll.mp3');
    element.start();
    await settle();

    expect(element.calls).toEqual(['play /themes/drumroll.mp3 muted', 'pause']);
    expect(element.muted).toBe(false);
  });

  it('primes once', () => {
    files.prime('/themes/drumroll.mp3');
    files.prime('/themes/drumroll.mp3');

    expect(element.calls).toHaveLength(1);
  });

  it('leaves a Theme that starts before the priming settles playing, and heard', async () => {
    files.prime('/themes/drumroll.mp3');
    void files.loop('/themes/lobby.mp3');
    element.start();
    await settle();

    expect(element.calls).toEqual(['play /themes/drumroll.mp3 muted', 'play /themes/lobby.mp3']);
    expect(element.muted).toBe(false);
    expect(element.loop).toBe(true);
  });

  it('settles a file played once when it ends', async () => {
    let ended = false;
    void files.playOnce('/themes/drumroll.mp3').then(() => (ended = true));
    element.start();
    await settle();
    expect(ended).toBe(false);

    element.dispatchEvent(new Event('ended'));
    await settle();
    expect(ended).toBe(true);
  });
});
