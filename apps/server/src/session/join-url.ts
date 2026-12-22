import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';

/** The machine's network interfaces by name, as `os.networkInterfaces()` returns them. */
type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>;

/**
 * Interface names that belong to VPNs, containers and virtual machines: a
 * phone on the Wi-Fi can't reach the laptop through them.
 */
const VIRTUAL_INTERFACE =
  /^(utun|tun|tap|ppp|ipsec|bridge|vmnet|vboxnet|docker|br-|veth|virbr|awdl|llw)/;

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
  interfaces: Interfaces = networkInterfaces(),
): string {
  const override = env['JOIN_URL']?.trim();
  if (override) return override;
  const host = lanAddress(interfaces) ?? '127.0.0.1';
  return `http://${host}:${port}/play`;
}

/**
 * The IPv4 address a phone on the LAN most likely reaches the laptop at. It
 * prefers a private address (10/8, 172.16/12, 192.168/16) on an interface that
 * is not a VPN, container or VM, then any private address, then any external one.
 */
function lanAddress(interfaces: Interfaces): string | undefined {
  const candidates = Object.entries(interfaces).flatMap(([name, addresses = []]) =>
    addresses
      .filter((address) => address.family === 'IPv4' && !address.internal)
      .map(({ address }) => ({ address, rank: rank(name, address) })),
  );
  candidates.sort((a, b) => a.rank - b.rank);
  return candidates[0]?.address;
}

/** Lower is better: 0 for a private address on a real interface, 1 for a private one elsewhere, 2 otherwise. */
function rank(interfaceName: string, address: string): number {
  if (!isPrivate(address)) return 2;
  return VIRTUAL_INTERFACE.test(interfaceName) ? 1 : 0;
}

function isPrivate(address: string): boolean {
  const [first, second] = address.split('.').map(Number);
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}
