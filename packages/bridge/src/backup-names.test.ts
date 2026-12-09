/**
 * Tests of the backup names' rules against the shared cases of `backup-names.json`, which
 * Android's unit tests run too.
 * @module
 */

import { describe, expect, it } from 'vitest';
import rules from '../backup-names.json' with { type: 'json' };
import {
	DEVICE_ID_ALPHABET,
	DEVICE_ID_LENGTH,
	isBackupName,
	isPartialBackupName,
	partialNameOf
} from './backup-names.ts';

describe('backup names', () => {
	it.each(rules.cases.backups)('accepts the backup %j', (name) => {
		expect(isBackupName(name)).toBe(true);
		expect(isPartialBackupName(name)).toBe(false);
		expect(isPartialBackupName(partialNameOf(name))).toBe(true);
	});

	it.each(rules.cases.partials)('accepts the partial file %j', (name) => {
		expect(isPartialBackupName(name)).toBe(true);
		expect(isBackupName(name)).toBe(false);
	});

	it.each(rules.cases.refused)('refuses %j', (name) => {
		expect(isBackupName(name)).toBe(false);
		expect(isPartialBackupName(name)).toBe(false);
	});

	it('draws device ids from 32 distinct characters, unchanged by lowercasing', () => {
		expect(new Set(DEVICE_ID_ALPHABET).size).toBe(32);
		expect(DEVICE_ID_ALPHABET.toLowerCase()).toBe(DEVICE_ID_ALPHABET);
		expect(DEVICE_ID_LENGTH).toBe(8);
	});

	it('accepts a device id of every character of the alphabet', () => {
		for (const character of DEVICE_ID_ALPHABET) {
			const id = character.repeat(DEVICE_ID_LENGTH);
			expect(isBackupName(`stargazing-backup-2026-12-07T12-00-00Z-${id}.json`)).toBe(true);
		}
	});
});
