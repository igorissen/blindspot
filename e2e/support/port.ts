import { readFile, writeFile } from 'node:fs/promises';
import { connect, createServer } from 'node:net';

/** The port this worktree's e2e server runs on, saved in `file` so later runs keep it (ADR 0005). */
export async function e2ePort(file: string): Promise<number> {
  const saved = await savedPort(file);
  if (saved && (await isFree(saved))) return saved;
  const port = await freePort();
  await writeFile(file, `${port}\n`);
  return port;
}

/** The port a previous run saved, if the file holds one the server would accept (1024 to 65535). */
async function savedPort(file: string): Promise<number | undefined> {
  const text = await readFile(file, 'utf8').catch(() => '');
  const port = Number(text.trim());
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : undefined;
}

/**
 * Whether the server could take `port`: nothing answers on 127.0.0.1, where the tests connect,
 * and it can listen on every interface, as the server does.
 */
async function isFree(port: number): Promise<boolean> {
  return !(await somethingAnswersOn(port)) && (await canListen(port));
}

function somethingAnswersOn(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

/** A port nothing holds on any interface, as the operating system picks it. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, () => {
      const address = server.address();
      server.close(() => {
        if (typeof address === 'object' && address) resolve(address.port);
        else reject(new Error('No port from the operating system.'));
      });
    });
  });
}
