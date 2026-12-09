/**
 * Limits per network (AGENTS.md, Rate limits): creating rooms and opening room sockets count per
 * network, since there are no accounts, through Cloudflare's rate limiting binding. A network is
 * the client's IPv4 address, or the /64 prefix of its IPv6 address (one subscriber's whole
 * block). The key is only counted by the binding, never stored or logged by us.
 * @module
 */

/** The `CF-Connecting-IP` header Cloudflare sets on every request; absent in local tests. */
const CLIENT_ADDRESS_HEADER = 'CF-Connecting-IP';

/** The network `address` belongs to, as the limit's key. */
export function networkKey(address: string | null): string {
	if (address === null || address === '') return 'unknown';
	if (!address.includes(':')) return address;
	return `${expandIpv6(address).slice(0, 4).join(':')}::/64`;
}

/** The eight groups of an IPv6 address, `::` expanded (an embedded IPv4 tail counts as two). */
function expandIpv6(address: string): readonly string[] {
	const [head = '', tail] = address.toLowerCase().split('::');
	const headGroups = head === '' ? [] : head.split(':');
	if (tail === undefined) return headGroups;
	const tailGroups = tail === '' ? [] : tail.split(':');
	const missing = Math.max(0, 8 - headGroups.length - tailGroups.length);
	return [...headGroups, ...Array<string>(missing).fill('0'), ...tailGroups];
}

/** Whether `request`'s network is still within `limit`. */
export async function withinNetworkLimit(limit: RateLimit, request: Request): Promise<boolean> {
	const { success } = await limit.limit({
		key: networkKey(request.headers.get(CLIENT_ADDRESS_HEADER))
	});
	return success;
}
