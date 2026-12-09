/**
 * Tests of display names: normalization (NFC, removed characters, spaces) and the length rule,
 * counted in characters.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { displayNameSchema, normalizeDisplayName } from './display-name.ts';

/** The name `input` becomes, or `undefined` when it is refused. */
function read(input: string): string | undefined {
	const result = v.safeParse(displayNameSchema, input);
	return result.success ? result.output : undefined;
}

describe('normalizeDisplayName', () => {
	it.each([
		['plain text', 'Alex', 'Alex'],
		['decomposed accents, composed (NFC)', 'Zoé', 'Zoé'],
		['control characters', 'A\u0000l\u0007e\u001bx', 'Alex'],
		['zero-width spaces and joiners', 'A​l‌e‍x﻿', 'Alex'],
		['direction overrides', '‮xela‬', 'xela'],
		['line and paragraph separators', 'Al ex ', 'Alex'],
		['private use characters', 'Alex', 'Alex'],
		['a lone surrogate', 'Al\uD800ex', 'Alex'],
		['surrounding spaces', '  Alex  ', 'Alex'],
		['runs of spaces, tabs and new lines', 'Alex \t\n  Doe', 'Alex Doe']
	])('removes or rewrites %s', (_case, input, expected) => {
		expect(normalizeDisplayName(input)).toBe(expected);
	});
});

describe('displayNameSchema', () => {
	it('accepts 1 to 32 characters, counting code points', () => {
		expect(read('A')).toBe('A');
		expect(read('a'.repeat(32))).toBe('a'.repeat(32));
		// 32 emoji: 64 UTF-16 code units, 32 characters.
		expect(read('😀'.repeat(32))).toBe('😀'.repeat(32));
	});

	it('refuses an empty name, after normalization too', () => {
		expect(read('')).toBeUndefined();
		expect(read('   ')).toBeUndefined();
		expect(read('​\u0000')).toBeUndefined();
	});

	it('refuses over 32 characters, after normalization', () => {
		expect(read('a'.repeat(33))).toBeUndefined();
		expect(read('😀'.repeat(33))).toBeUndefined();
		expect(read(` ${'a'.repeat(32)} `)).toBe('a'.repeat(32));
	});

	it('refuses input far longer than a name before reading it', () => {
		expect(read('​'.repeat(513) + 'Alex')).toBeUndefined();
	});

	it("refuses what isn't a string", () => {
		expect(v.is(displayNameSchema, 42)).toBe(false);
	});
});
