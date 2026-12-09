/**
 * What the interface says about an update's status: one sentence, shared by the update banner and
 * the settings, through the i18n layer.
 * @module
 */

import { formatPercent } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import type { UpdateError } from './update-shell.ts';
import type { UpdateStatus } from './update-state.svelte.ts';

function errorMessage(error: UpdateError): string {
	switch (error) {
		case 'unavailable':
			return m.updates_unsupported();
		case 'network':
			return m.updates_error_network();
		case 'invalidFeed':
			return m.updates_error_invalid_feed();
		case 'download':
			return m.updates_error_download();
		case 'install':
			return m.updates_error_install();
		default: {
			const unknown: never = error;
			return unknown;
		}
	}
}

/** The sentence describing `status`, or `undefined` before anything is known. */
export function updateMessage(status: UpdateStatus): string | undefined {
	switch (status.kind) {
		case 'idle':
			return undefined;
		case 'unsupported':
			return m.updates_unsupported();
		case 'checking':
			return m.updates_checking();
		case 'upToDate':
			return m.updates_up_to_date();
		case 'available':
			return m.updates_available({ release: status.release });
		case 'downloading':
			return m.updates_downloading({
				release: status.release,
				progress: formatPercent(Math.round(status.progress * 100))
			});
		case 'ready':
			return m.updates_ready({ release: status.release });
		case 'waiting':
			return m.updates_waiting({ release: status.release });
		case 'installing':
			return m.updates_installing({ release: status.release });
		case 'confirming':
			return m.updates_confirming({ release: status.release });
		case 'failed':
			return errorMessage(status.error);
		default: {
			const unknown: never = status;
			return unknown;
		}
	}
}
