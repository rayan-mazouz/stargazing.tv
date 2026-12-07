/**
 * The title of a page that has nothing to show, from its status: shared by the error message
 * and the routes that give that page its `<title>`.
 * @module
 */

import { m } from '#lib/i18n/messages/messages.js';

/** "Page not found" for a 404, "Something went wrong" for anything else. */
export function errorTitle(status: number): string {
	return status === 404 ? m.not_found_title() : m.error_title();
}
