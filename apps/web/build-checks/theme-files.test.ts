import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The web workspace runs the build checks, from `apps/web`. */
const THEMES_DIR = resolve('public', 'themes');
const README = resolve('..', '..', 'README.md');

/** Each shipped file, with the title its credits name it by (#145). */
const FILES = [
  { file: 'lobby.mp3', title: 'Dance the Night Away' },
  { file: 'reveal.mp3', title: 'Miami Viceroy' },
  { file: 'results.mp3', title: 'Touch of Funk' },
  { file: 'drumroll.mp3', title: 'drumroll.wav' },
];

/** Kevin MacLeod's credit, word for word as he asks for it. */
const MACLEOD_CREDIT =
  '"Miami Viceroy" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 License http://creativecommons.org/licenses/by/4.0/';

describe('the Themes’ shipped files', () => {
  it('ships each file, and no other audio', () => {
    const audio = readdirSync(THEMES_DIR).filter((name) => name !== 'LICENSES.md');

    expect(audio.sort()).toEqual(FILES.map(({ file }) => file).sort());
  });

  it.each(FILES)('keeps $file under 1 MB', ({ file }) => {
    expect(statSync(join(THEMES_DIR, file)).size).toBeLessThan(1_000_000);
  });

  it.each(FILES)('credits $file in LICENSES.md and the README', ({ file, title }) => {
    const licenses = readFileSync(join(THEMES_DIR, 'LICENSES.md'), 'utf8');
    const credits = readFileSync(README, 'utf8').split('## Music credits')[1] ?? '';

    expect(licenses).toContain(`\`${file}\``);
    expect(licenses).toContain(title);
    expect(credits).toContain(title);
  });

  it('gives Kevin MacLeod’s credit word for word', () => {
    expect(readFileSync(join(THEMES_DIR, 'LICENSES.md'), 'utf8')).toContain(MACLEOD_CREDIT);
    expect(readFileSync(README, 'utf8')).toContain(MACLEOD_CREDIT);
  });
});
