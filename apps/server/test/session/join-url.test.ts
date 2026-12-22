import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { joinUrlFrom } from '../../src/session/join-url.js';

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
  return {
    address,
    family: 'IPv4',
    internal,
    netmask: '255.255.255.0',
    mac: '00:00:00:00:00:00',
    cidr: `${address}/24`,
  };
}

const LAN_INTERFACES = {
  lo0: [ipv4('127.0.0.1', true)],
  en0: [ipv4('192.168.1.5')],
};

describe('joinUrlFrom', () => {
  it('returns the JOIN_URL override when set', () => {
    const url = joinUrlFrom({ JOIN_URL: 'http://10.0.0.5:8888/play' }, 8888, LAN_INTERFACES);

    expect(url).toBe('http://10.0.0.5:8888/play');
  });

  it('trims the JOIN_URL override', () => {
    const url = joinUrlFrom({ JOIN_URL: '  http://10.0.0.5:8888/play  ' }, 8888, LAN_INTERFACES);

    expect(url).toBe('http://10.0.0.5:8888/play');
  });

  it('detects the LAN address when JOIN_URL is not set', () => {
    const url = joinUrlFrom({}, 8888, LAN_INTERFACES);

    expect(url).toBe('http://192.168.1.5:8888/play');
  });

  it('skips internal addresses when detecting the LAN address', () => {
    const url = joinUrlFrom({}, 8888, { lo0: [ipv4('127.0.0.1', true)] });

    expect(url).toBe('http://127.0.0.1:8888/play');
  });

  it('falls back to loopback when no LAN address is found', () => {
    const url = joinUrlFrom({}, 8888, {});

    expect(url).toBe('http://127.0.0.1:8888/play');
  });

  it('prefers the Wi-Fi address over a VPN or container address listed first', () => {
    const url = joinUrlFrom({}, 8888, {
      utun4: [ipv4('10.8.0.2')],
      bridge100: [ipv4('192.168.64.1')],
      en0: [ipv4('192.168.1.5')],
    });

    expect(url).toBe('http://192.168.1.5:8888/play');
  });

  it('prefers a private address over a public one', () => {
    const url = joinUrlFrom({}, 8888, {
      en1: [ipv4('203.0.113.7')],
      en0: [ipv4('172.20.10.3')],
    });

    expect(url).toBe('http://172.20.10.3:8888/play');
  });

  it('still uses a VPN address when it is the only one', () => {
    const url = joinUrlFrom({}, 8888, { utun4: [ipv4('10.8.0.2')] });

    expect(url).toBe('http://10.8.0.2:8888/play');
  });

  it('uses the given port in the detected URL', () => {
    const url = joinUrlFrom({}, 3000, LAN_INTERFACES);

    expect(url).toBe('http://192.168.1.5:3000/play');
  });
});
