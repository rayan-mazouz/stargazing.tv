/**
 * Limits per network (AGENTS.md, Rate limits): creating rooms and opening room sockets count per
 * network, since there are no accounts, through Cloudflare's rate limiting binding. A network is
 * the client's IPv4 address, or the /56 prefix of its IPv6 address: a home or hosted subscriber
 * gets a /56 or a /48, so counting a /64 would let one subscriber count as 256 networks or more,
 * while a mobile carrier gives each device its own /64, so a /56 groups at most a few devices.
 * The key is only counted by the binding, never stored or logged by us.
 * @module
 */

/** The `CF-Connecting-IP` header Cloudflare sets on every request; absent in local tests. */
const CLIENT_ADDRESS_HEADER = 'CF-Connecting-IP';

/** The bits of an IPv6 network prefix the limit counts as one network. */
const IPV6_NETWORK_PREFIX_BITS = 56;

/** The network `address` belongs to, as the limit's key. */
export function networkKey(address: string | null): string {
	if (address === null || address === '') return 'unknown';
	if (!address.includes(':')) return address;
	const [first = 0, second = 0, third = 0, fourth = 0] = ipv6Groups(address);
	// A /56 is the first three groups and the high byte of the fourth.
	const groups = [first, second, third, fourth & 0xff00].map((group) => group.toString(16));
	return `${groups.join(':')}::/${String(IPV6_NETWORK_PREFIX_BITS)}`;
}

/**
 * The first groups of an IPv6 address as numbers, `::` expanded (an embedded IPv4 tail counts as
 * two groups); an unreadable group reads as 0, which only merges it with others.
 */
function ipv6Groups(address: string): readonly number[] {
	const [head = '', tail] = address.split('::');
	const headGroups = groupsOf(head);
	if (tail === undefined) return headGroups.map(groupValue);
	const tailGroups = groupsOf(tail);
	const tailLength = tailGroups.reduce((count, group) => count + (group.includes('.') ? 2 : 1), 0);
	const missing = Math.max(0, 8 - headGroups.length - tailLength);
	return [...headGroups.map(groupValue), ...Array<number>(missing).fill(0)];
}

function groupsOf(part: string): readonly string[] {
	return part === '' ? [] : part.split(':');
}

function groupValue(group: string): number {
	return /^[0-9a-f]{1,4}$/iu.test(group) ? Number.parseInt(group, 16) : 0;
}

/** Whether `request`'s network is still within `limit`. */
export async function withinNetworkLimit(limit: RateLimit, request: Request): Promise<boolean> {
	const { success } = await limit.limit({
		key: networkKey(request.headers.get(CLIENT_ADDRESS_HEADER))
	});
	return success;
}
