/**
 * Tests of the network a request counts against: its IPv4 address, or its IPv6 /64 prefix.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { networkKey } from './network-limit.ts';

describe('networkKey', () => {
	it.each([
		['an IPv4 address', '203.0.113.7', '203.0.113.7'],
		['a full IPv6 address', '2001:db8:aaaa:bbbb:1:2:3:4', '2001:db8:aaaa:bbbb::/64'],
		['a compressed IPv6 address', '2001:DB8:1::5', '2001:db8:1:0::/64'],
		['an address of the same /64', '2001:db8:1:0:ffff::1', '2001:db8:1:0::/64'],
		['the loopback', '::1', '0:0:0:0::/64'],
		['no address (local tests)', null, 'unknown']
	])('counts %s', (_case, address, key) => {
		expect(networkKey(address)).toBe(key);
	});
});
