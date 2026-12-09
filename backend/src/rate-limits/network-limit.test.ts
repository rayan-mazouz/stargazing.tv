/**
 * Tests of the network a request counts against: its IPv4 address, or its IPv6 /56 prefix.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { networkKey } from './network-limit.ts';

describe('networkKey', () => {
	it.each([
		['an IPv4 address', '203.0.113.7', '203.0.113.7'],
		['a full IPv6 address', '2001:db8:aaaa:bbcc:1:2:3:4', '2001:db8:aaaa:bb00::/56'],
		['a compressed IPv6 address', '2001:DB8:1::5', '2001:db8:1:0::/56'],
		['another /64 of the same /56', '2001:db8:1:ff:ffff::1', '2001:db8:1:0::/56'],
		['the next /56', '2001:db8:1:100::1', '2001:db8:1:100::/56'],
		['leading zeros written out', '2001:0db8:0001:01ff::1', '2001:db8:1:100::/56'],
		['an embedded IPv4 tail', '::ffff:192.0.2.1', '0:0:0:0::/56'],
		['groups after the gap', '2001::ab00:1:2:3:4', '2001:0:0:ab00::/56'],
		['a gap of a single group', '2001:db8::ab00:2:3:4:5', '2001:db8:0:ab00::/56'],
		['a short head', '2001:db8::1', '2001:db8:0:0::/56'],
		['an IPv4 tail after the gap', '2001::ab:cd12:2:3:192.0.2.1', '2001:0:ab:cd00::/56'],
		['the loopback', '::1', '0:0:0:0::/56'],
		['no address (local tests)', null, 'unknown']
	])('counts %s', (_case, address, key) => {
		expect(networkKey(address)).toBe(key);
	});
});
