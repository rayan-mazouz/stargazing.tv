/**
 * Invite pointers: how the website finds the unlisted downloads. For the current invite code (a
 * CI secret, `INVITE_CODE`), the bucket holds `invite/{SHA-256 of the normalized code, hex}.json`,
 * whose content names the app path (`app-path.ts`). Whoever has the code finds the pointer;
 * nobody else can list or guess it. `just invite-code` writes the current code's pointer and
 * deletes every other one.
 *
 * Hashing uses Web Crypto, which Node and browsers both have.
 * @module
 */

import * as v from 'valibot';
import { appPathSchema, type AppPath } from './app-path.ts';

/** The pointer's format name. */
export const INVITE_POINTER_FORMAT = 'stargazing-invite';

/** The one version of the format written and read. */
export const INVITE_POINTER_VERSION = 0;

/** The folder of the bucket that holds the pointers. */
export const INVITE_POINTER_FOLDER = 'invite';

/** A normalized invite code: 8 to 64 upper-case letters and digits. */
const NORMALIZED_CODE_PATTERN = /^[A-Z0-9]{8,64}$/;

/**
 * The invite code as people write it, normalized: upper case, without spaces or dashes; or
 * `undefined` when what is left isn't 8 to 64 letters and digits.
 *
 * @example
 * normalizeInviteCode('7kq2-m9xd ab12'); // '7KQ2M9XDAB12'
 */
export function normalizeInviteCode(code: string): string | undefined {
	const normalized = code.toUpperCase().replace(/[\s-]/g, '');
	return NORMALIZED_CODE_PATTERN.test(normalized) ? normalized : undefined;
}

/** The pointer's key in the bucket for the normalized invite code `normalizedCode`. */
export async function invitePointerKey(normalizedCode: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizedCode));
	const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
		''
	);
	return `${INVITE_POINTER_FOLDER}/${hex}.json`;
}

const pointerSchema = v.strictObject({
	format: v.literal(INVITE_POINTER_FORMAT),
	version: v.literal(INVITE_POINTER_VERSION),
	appPath: appPathSchema
});

/** A validated invite pointer. */
export type InvitePointer = v.InferOutput<typeof pointerSchema>;

/** The pointer naming `appPath`. */
export function invitePointer(appPath: AppPath): InvitePointer {
	return { format: INVITE_POINTER_FORMAT, version: INVITE_POINTER_VERSION, appPath };
}

/** The app path a parsed pointer names, or `undefined` when it isn't a valid pointer. */
export function parseInvitePointer(value: unknown): AppPath | undefined {
	const result = v.safeParse(pointerSchema, value);
	return result.success ? result.output.appPath : undefined;
}
