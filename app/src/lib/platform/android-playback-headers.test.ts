/**
 * Checks the Android stream proxy sends telescope's playback headers: the Kotlin constant
 * (`android/…/streams/PlaybackHeaders.kt`) can't import telescope, so this test reads it and fails
 * when the two differ.
 * @module
 */

import { readFileSync } from 'node:fs';
import { PLAYBACK_HEADERS } from '@stargazing/telescope';
import { expect, it } from 'vitest';

const kotlinSource = readFileSync(
	new URL(
		'../../../android/app/src/main/kotlin/tv/stargazing/app/streams/PlaybackHeaders.kt',
		import.meta.url
	),
	'utf8'
);

it("sends telescope's playback headers from the Android stream proxy", () => {
	const declared: Record<string, string> = {};
	for (const [, name = '', value = ''] of kotlinSource.matchAll(/"([A-Za-z-]+)" to "([^"]*)"/g)) {
		declared[name] = value;
	}
	expect(declared).toStrictEqual({ ...PLAYBACK_HEADERS });
});
