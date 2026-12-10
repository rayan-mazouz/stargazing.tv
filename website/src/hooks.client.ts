/**
 * The browser hook, run once when the website starts in a page. Invite pages are rendered in the
 * browser from one shell (`invite.html`), so `<html lang>` is set here from the address's language
 * (prerendered pages already have it).
 * @module
 */

import type { ClientInit } from '@sveltejs/kit/hooks';
import { getLocale } from '#lib/i18n/messages/runtime.js';

export const init: ClientInit = () => {
	document.documentElement.lang = getLocale();
};
