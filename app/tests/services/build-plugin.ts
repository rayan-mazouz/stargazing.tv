/**
 * The end-to-end build's one difference from a release (`vite build --mode e2e`): telescope's
 * sealed exchange with the stream API, which only the real stream API can answer, is replaced by
 * the exchange in the clear (`clear-exchange.ts`), which the suites' fake stream API answers.
 * @module
 */

import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const clearExchange = fileURLToPath(new URL('clear-exchange.ts', import.meta.url));
const telescopeSources = fileURLToPath(
	new URL('../../../packages/telescope/src/', import.meta.url)
);

/** The Vite plugin that swaps telescope's sealed exchange for the exchange in the clear. */
export function clearStreamApiExchange(): Plugin {
	return {
		name: 'stargazing:clear-stream-api-exchange',
		enforce: 'pre',
		resolveId(source, importer) {
			if (source !== './sealed-exchange.ts' || importer?.startsWith(telescopeSources) !== true) {
				return undefined;
			}
			return clearExchange;
		}
	};
}
