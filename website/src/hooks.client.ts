/**
 * The browser hook, run once when the website starts in a page. Invite pages are rendered in the
 * browser from one shell (`invite.html`), so this is where they get their language: a visitor
 * arriving from elsewhere whose browser prefers French is moved to the French address of the
 * invite, and `<html lang>` follows the address's language (prerendered pages already have it).
 * @module
 */

import type { ClientInit } from '@sveltejs/kit/hooks';
import { localizedInvitePath } from '#lib/i18n/preferred-locale.ts';
import { getLocale } from '#lib/i18n/messages/runtime.js';

export const init: ClientInit = async () => {
	const localized = localizedInvitePath(
		new URL(location.href),
		document.referrer,
		navigator.languages
	);
	if (localized !== undefined) {
		location.replace(localized);
		// The page is being replaced: never start the website in the other language.
		await new Promise<never>(() => undefined);
	}
	document.documentElement.lang = getLocale();
};
