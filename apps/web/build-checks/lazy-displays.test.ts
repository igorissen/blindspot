import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Each display page, found in the built code by its component selector. */
const PAGES = [
  { display: 'host', selector: 'bs-host-page' },
  { display: 'board', selector: 'bs-board-page' },
  { display: 'play', selector: 'bs-play-page' },
];

const STATIC_IMPORT = /(?:from|import)\s*"\.\/([^"]+\.js)"/g;
const INDEX_SCRIPT = /<script[^>]*\ssrc="([^"]+\.js)"/g;

describe('the production build', () => {
  let outDir: string;
  let browserDir: string;
  let initialFiles: Set<string>;
  let allFiles: string[];

  const read = (file: string) => readFileSync(join(browserDir, file), 'utf8');

  beforeAll(() => {
    outDir = mkdtempSync(join(tmpdir(), 'blindspot-web-build-'));
    execFileSync('npx', ['ng', 'build', '--output-path', outDir], { stdio: 'pipe' });
    browserDir = join(outDir, 'browser');

    // What a phone loads before navigating: index.html's scripts and everything they import statically.
    const pending = [...read('index.html').matchAll(INDEX_SCRIPT)].map(([, src]) => src);
    initialFiles = new Set();
    while (pending.length > 0) {
      const file = pending.pop()!;
      if (initialFiles.has(file)) continue;
      initialFiles.add(file);
      pending.push(...[...read(file).matchAll(STATIC_IMPORT)].map(([, src]) => src));
    }
    allFiles = readdirSync(browserDir).filter((file) => file.endsWith('.js'));
  }, 120_000);

  afterAll(() => {
    if (outDir && existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  });

  it('loads some code up front', () => {
    expect(initialFiles.size).toBeGreaterThan(0);
  });

  it.each(PAGES)('keeps the /$display page out of the initial bundle', ({ selector }) => {
    const filesWithPage = allFiles.filter((file) => read(file).includes(selector));

    expect(filesWithPage).not.toHaveLength(0);
    expect(filesWithPage.filter((file) => initialFiles.has(file))).toEqual([]);
  });

  it('ships no Valibot to the displays, since schemas stay in the server-only entry', () => {
    const filesWithValibot = allFiles.filter((file) => /valibot|ValiError/i.test(read(file)));

    expect(filesWithValibot).toEqual([]);
  });
});
