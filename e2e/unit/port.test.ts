import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { e2ePort } from '../support/port.js';

let dir: string;
let portFile: string;
const servers: Server[] = [];

/** Holds a port, as another worktree's server would: on 127.0.0.1, or on every interface when host is omitted. */
async function hold(port = 0, host?: string): Promise<number> {
  const server = createServer();
  servers.push(server);
  await new Promise<void>((resolve) => server.listen({ port, host }, resolve));
  const address = server.address();
  if (typeof address !== 'object' || !address) throw new Error('no address');
  return address.port;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'e2e-port-'));
  portFile = join(dir, '.port');
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
  await rm(dir, { recursive: true, force: true });
});

describe('e2ePort', () => {
  it('picks a free port and saves it when none is saved', async () => {
    const port = await e2ePort(portFile);

    expect(await readFile(portFile, 'utf8')).toBe(`${port}\n`);
    await expect(hold(port, '127.0.0.1')).resolves.toBe(port);
  });

  it('keeps the saved port while it is free', async () => {
    const first = await e2ePort(portFile);

    expect(await e2ePort(portFile)).toBe(first);
  });

  it.each([
    ['127.0.0.1', '127.0.0.1'],
    ['every interface', undefined],
  ])('picks and saves a new port when something holds the saved one on %s', async (_, host) => {
    const taken = await hold(0, host);
    await writeFile(portFile, `${taken}\n`);

    const port = await e2ePort(portFile);

    expect(port).not.toBe(taken);
    expect(await readFile(portFile, 'utf8')).toBe(`${port}\n`);
  });

  it.each(['not a port', '70000'])(
    'picks and saves a new port when the saved one is "%s"',
    async (saved) => {
      await writeFile(portFile, `${saved}\n`);

      const port = await e2ePort(portFile);

      expect(await readFile(portFile, 'utf8')).toBe(`${port}\n`);
    },
  );
});
