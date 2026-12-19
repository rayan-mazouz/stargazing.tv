/**
 * Tests of stored records: what a reader accepts, and how it refuses another format, another
 * version or an invalid value.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_FORMAT } from './settings.ts';
import { readStoredRecord, storedRecord } from './stored-record.ts';

describe('readStoredRecord', () => {
	it('reads back what was stored', () => {
		const record = storedRecord(SETTINGS_FORMAT, DEFAULT_SETTINGS);
		expect(record).toEqual({
			format: 'stargazing.settings',
			version: 0,
			value: {
				showAdult: false,
				showSoftcore: true,
				showSpecials: true,
				language: 'en',
				autoplayNextEpisode: true,
				skipIntros: false,
				skipOutros: false,
				seekStep: 10,
				animeAudio: 'original',
				animeSubtitleLanguage: 'en',
				audioLanguage: 'en',
				timeDisplay: 'elapsed',
				subtitleStyle: {
					size: 'medium',
					textColour: 'white',
					backgroundColour: 'black',
					backgroundOpacity: 0.5,
					edge: 'shadow',
					weight: 'regular',
					position: 'bottom-4'
				},
				visualEffects: 'automatic',
				colourTheme: 'cobalt',
				installUpdatesAutomatically: true
			}
		});
		expect(readStoredRecord(SETTINGS_FORMAT, record)).toEqual({
			ok: true,
			value: DEFAULT_SETTINGS
		});
	});

	it('names both versions when the record is of another version', () => {
		expect(
			readStoredRecord(SETTINGS_FORMAT, {
				format: 'stargazing.settings',
				version: 1,
				value: {}
			})
		).toEqual({ ok: false, error: { kind: 'unsupportedVersion', found: 1, expected: 0 } });
	});

	it.each([
		['nothing', undefined],
		['another format', { format: 'stargazing.device-settings', version: 0, value: {} }],
		['no version', { format: 'stargazing.settings', value: DEFAULT_SETTINGS }],
		[
			'a value missing a field',
			{ format: 'stargazing.settings', version: 0, value: { showAdult: true } }
		],
		[
			'a value with an unknown choice',
			{
				format: 'stargazing.settings',
				version: 0,
				value: { ...DEFAULT_SETTINGS, visualEffects: 'fancy' }
			}
		],
		[
			'a language the interface lacks',
			{
				format: 'stargazing.settings',
				version: 0,
				value: { ...DEFAULT_SETTINGS, language: 'de' }
			}
		]
	])('refuses %s as invalid', (_case, record) => {
		expect(readStoredRecord(SETTINGS_FORMAT, record)).toEqual({
			ok: false,
			error: { kind: 'invalid' }
		});
	});
});
