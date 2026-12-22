import { isIPv4, isIPv6 } from 'node:net';

/** How an IPv4 address appears on a dual-stack socket, such as `::ffff:127.0.0.1`. */
const IPV4_MAPPED = /^::ffff:(?<ipv4>[\d.]+)$/i;

/**
 * Whether a connection's remote address is the laptop itself (127.0.0.0/8 or ::1).
 * The Host Console and Board accept only these, so no phone on the LAN can take them (ADR 0003).
 */
export function isLoopback(address: string): boolean {
  const ipv4 = IPV4_MAPPED.exec(address)?.groups?.ipv4 ?? address;
  if (isIPv4(ipv4)) return ipv4.startsWith('127.');
  return isIPv6(address) && expandsToLoopback(address);
}

/** `::1` however it is written: seven zero groups, then 1. */
function expandsToLoopback(ipv6: string): boolean {
  const [head = '', tail] = ipv6.split('::');
  const groups = (part: string) => (part === '' ? [] : part.split(':'));
  const written = [...groups(head), ...(tail === undefined ? [] : groups(tail))];
  const zeros = Array<string>(8 - written.length).fill('0');
  const all = tail === undefined ? written : [...groups(head), ...zeros, ...groups(tail)];
  return (
    all.length === 8 && all.every((group, i) => Number.parseInt(group, 16) === (i === 7 ? 1 : 0))
  );
}
