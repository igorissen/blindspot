import { describe, expect, it } from 'vitest';
import { isLoopback } from '../../src/session/loopback.js';

describe('isLoopback', () => {
  it.each(['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1', '0:0:0:0:0:0:0:1'])(
    'accepts %s, an address on the laptop itself',
    (address) => {
      expect(isLoopback(address)).toBe(true);
    },
  );

  it.each([
    '192.168.1.20',
    '10.0.0.5',
    '::ffff:192.168.1.20',
    'fe80::1',
    '128.0.0.1',
    '1127.0.0.1',
    '::ffff:1127.0.0.1',
    '',
    'localhost',
  ])('refuses %j, which is not a loopback address', (address) => {
    expect(isLoopback(address)).toBe(false);
  });
});
