import type { INestApplication } from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DISPLAYS } from '@blindspot/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../src/server.js';
import { TEST_JOIN_URL } from './support/test-server.js';

const INDEX_HTML = '<!doctype html><html><body><bs-root>fixture client</bs-root></body></html>';

describe('the server serves the client app', () => {
  let clientDir: string;
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    clientDir = await mkdtemp(join(tmpdir(), 'blindspot-client-'));
    await writeFile(join(clientDir, 'index.html'), INDEX_HTML);
    await writeFile(join(clientDir, 'main-ABC123.js'), 'console.log("main");');

    app = await startServer({
      port: 0,
      clientDir,
      musicSource: { kind: 'fake' },
      joinUrl: TEST_JOIN_URL,
    });
    const { port } = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app?.close();
    await rm(clientDir, { recursive: true, force: true });
  });

  it('listens on every interface, so phones on the LAN can reach it', () => {
    const { address } = app.getHttpServer().address() as AddressInfo;

    expect(['0.0.0.0', '::']).toContain(address);
  });

  it.each(DISPLAYS)('answers /%s with the client index.html', async (display) => {
    const response = await fetch(`${baseUrl}/${display}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/text\/html/);
    expect(await response.text()).toBe(INDEX_HTML);
  });

  it('serves the built scripts as JavaScript', async () => {
    const response = await fetch(`${baseUrl}/main-ABC123.js`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/javascript/);
    expect(await response.text()).toBe('console.log("main");');
  });

  it('sends a Sign in again under the fake music source straight back to the Host Console', async () => {
    const response = await fetch(`${baseUrl}/login`, { redirect: 'manual' });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/host');
  });
});
