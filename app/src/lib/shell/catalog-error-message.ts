/**
 * What the interface says for each way a catalog request can fail (AGENTS.md, Data): one
 * message per kind, from the message catalog.
 * @module
 */

import type { CatalogError } from '#lib/catalog/catalog-error.ts';
import { m } from '#lib/i18n/messages/messages.js';

/** The message for `error`. */
export function catalogErrorMessage(error: CatalogError): string {
	switch (error.kind) {
		case 'network':
			return m.error_network();
		case 'timeout':
			return m.error_timeout();
		case 'rateLimited':
			return m.error_rate_limited();
		case 'notFound':
			return m.not_found_message();
		case 'invalidResponse':
		case 'upstream':
			return m.error_upstream();
		case 'aborted':
			return m.error_message();
		default: {
			const unknownKind: never = error;
			return unknownKind;
		}
	}
}
