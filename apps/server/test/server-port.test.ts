import { describe, expect, it } from 'vitest';
import { serverPortFrom } from '../src/server-port.js';

describe('serverPortFrom', () => {
  it('defaults to 8888, the port the Spotify redirect URI names', () => {
    expect(serverPortFrom({})).toBe(8888);
  });

  it('uses BLINDSPOT_PORT when set', () => {
    expect(serverPortFrom({ BLINDSPOT_PORT: '9123' })).toBe(9123);
  });

  it.each(['', '  '])('treats a blank BLINDSPOT_PORT as unset', (port) => {
    expect(serverPortFrom({ BLINDSPOT_PORT: port })).toBe(8888);
  });

  it.each(['1023', '65536', '88.5', 'abc', '0x2400', '1e4'])(
    'refuses BLINDSPOT_PORT "%s"',
    (port) => {
      expect(() => serverPortFrom({ BLINDSPOT_PORT: port })).toThrow(
        `BLINDSPOT_PORT must be a whole number from 1024 to 65535, not "${port}".`,
      );
    },
  );
});
