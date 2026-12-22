import { networkInterfaces } from 'node:os';

/**
 * The URL a Player opens on their phone to join the Session: the laptop's LAN
 * address, so phones on the same Wi-Fi reach the Player Controller. A `.env`
 * value (`JOIN_URL`) overrides the detected address. When no LAN address is
 * found, falls back to loopback: the Host can still open the Player Controller
 * on the laptop itself, and set `JOIN_URL` to serve phones.
 */
export function joinUrlFrom(
  env: NodeJS.ProcessEnv,
  port: number,
  interfaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]> = networkInterfaces(),
): string {
  const override = env['JOIN_URL']?.trim();
  if (override) return override;
  const address = lanAddress(interfaces);
  if (!address) {
    return `http://127.0.0.1:${port}/play`;
  }
  return `http://${address}:${port}/play`;
}

/** The first non-internal IPv4 address, as a phone on the LAN would reach it. */
function lanAddress(
  interfaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>,
): string | undefined {
  return Object.values(interfaces)
    .flat()
    .find((address) => address?.family === 'IPv4' && !address.internal)?.address;
}
