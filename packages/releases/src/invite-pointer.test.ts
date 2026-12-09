/**
 * Tests of invite pointers: the code's normalization, the pointer's key and its content.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseAppPath } from './app-path.ts';
import {
	invitePointer,
	invitePointerKey,
	normalizeInviteCode,
	parseInvitePointer
} from './invite-pointer.ts';

const APP_PATH = parseAppPath('0123456789abcdef0123456789abcdef');

describe('normalizeInviteCode', () => {
	it('upper-cases the code and drops spaces and dashes', () => {
		expect(normalizeInviteCode(' 7kq2-m9xd ab12 ')).toBe('7KQ2M9XDAB12');
	});

	it.each(['short', 'seven77', 'abc_defgh', 'été-2026-x', 'A'.repeat(65)])('refuses %j', (code) => {
		expect(normalizeInviteCode(code)).toBeUndefined();
	});
});

describe('invitePointerKey', () => {
	it("is the hex SHA-256 of the normalized code, in the pointers' folder", async () => {
		// SHA-256 of "ABCDEFGH".
		expect(await invitePointerKey('ABCDEFGH')).toBe(
			'invite/9ac2197d9258257b1ae8463e4214e4cd0a578bc1517f2415928b91be4283fc48.json'
		);
	});
});

describe('invite pointers', () => {
	it('names the app path, and reads back', () => {
		if (APP_PATH === undefined) throw new Error('invalid app path');
		const pointer = invitePointer(APP_PATH);
		expect(pointer).toEqual({ format: 'stargazing-invite', version: 0, appPath: APP_PATH });
		expect(parseInvitePointer(JSON.parse(JSON.stringify(pointer)))).toBe(APP_PATH);
	});

	it.each([
		['another version', { format: 'stargazing-invite', version: 1, appPath: APP_PATH }],
		['an app path that is too short', { format: 'stargazing-invite', version: 0, appPath: 'abc' }],
		[
			'an app path with a slash',
			{ format: 'stargazing-invite', version: 0, appPath: `${'a'.repeat(32)}/x` }
		],
		['an unknown field', { format: 'stargazing-invite', version: 0, appPath: APP_PATH, url: 'x' }]
	])('refuses %s', (_case, value) => {
		expect(parseInvitePointer(value)).toBeUndefined();
	});
});
