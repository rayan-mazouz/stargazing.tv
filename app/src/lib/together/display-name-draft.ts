/**
 * Saving a typed display name: normalized and checked as the room checks it, then kept in the
 * settings. The settings' field and the start and join forms all save through it.
 * @module
 */

import { displayNameSchema, type DisplayName } from '@stargazing/room-protocol';
import * as v from 'valibot';
import type { SettingsState } from '#lib/library/settings-state.svelte.ts';

/** `draft` as a display name, or `undefined` when it can't be one. */
export function readDisplayName(draft: string): DisplayName | undefined {
	const result = v.safeParse(displayNameSchema, draft);
	return result.success ? result.output : undefined;
}

/** Saves `draft` as the display name in `settings`; whether it could be one. */
export function saveDisplayName(settings: SettingsState, draft: string): boolean {
	const name = readDisplayName(draft);
	if (name === undefined) return false;
	if (name !== settings.displayName) settings.update({ displayName: name });
	return true;
}
