/**
 * Display names: what a participant is called in a room, picked once and kept in the device's
 * settings. A name is normalized (NFC, control and invisible formatting characters removed,
 * spaces collapsed and trimmed), then must hold 1 to {@link MAX_DISPLAY_NAME_LENGTH}
 * characters. The app normalizes and checks it when it is typed, and the room again when it
 * arrives. It is always rendered as text.
 * @module
 */

import * as v from 'valibot';

/** The most characters (code points) a display name holds. */
export const MAX_DISPLAY_NAME_LENGTH = 32;

/**
 * Characters removed from names: controls (`Cc`), invisible formatting characters such as
 * zero-width spaces and direction overrides (`Cf`), line and paragraph separators, private use
 * and lone surrogates.
 */
const REMOVED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}]/gu;

/** Any run of white space, collapsed into one space. */
const SPACES = /\s+/gu;

/**
 * `input` as a display name is kept: NFC, without the characters names never hold, spaces
 * collapsed and trimmed. It may come out empty or too long: {@link displayNameSchema} checks.
 */
export function normalizeDisplayName(input: string): string {
	return input.normalize('NFC').replace(REMOVED, '').replace(SPACES, ' ').trim();
}

/** How many characters (code points) `name` has. */
export function displayNameLength(name: string): number {
	return Array.from(name).length;
}

/**
 * Validates a display name: normalized by {@link normalizeDisplayName}, then 1 to
 * {@link MAX_DISPLAY_NAME_LENGTH} characters. Input longer than any name could be once
 * normalized (a generous cap) is refused before it is read.
 */
export const displayNameSchema = v.pipe(
	v.string(),
	v.maxLength(MAX_DISPLAY_NAME_LENGTH * 16, 'display name too long'),
	v.transform(normalizeDisplayName),
	v.check((name) => name.length > 0, 'display name empty'),
	v.check(
		(name) => displayNameLength(name) <= MAX_DISPLAY_NAME_LENGTH,
		`display name over ${String(MAX_DISPLAY_NAME_LENGTH)} characters`
	),
	v.brand('DisplayName')
);

/** A normalized display name, created only by {@link displayNameSchema}. */
export type DisplayName = v.InferOutput<typeof displayNameSchema>;
