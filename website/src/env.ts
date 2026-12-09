/**
 * The website's environment variables, declared for SvelteKit: all public and static, so they
 * are inlined at build time and read from `$app/env/public`, each validated by its schema from
 * `#lib/configuration/website-configuration`.
 * @module
 */

import { defineEnvVars } from '@sveltejs/kit/env';
import {
	downloadOriginSchema,
	websiteOriginSchema
} from '#lib/configuration/website-configuration.ts';

/** The variables SvelteKit exposes through `$app/env/public`. */
export const variables = defineEnvVars({
	PUBLIC_WEBSITE_ORIGIN: {
		public: true,
		static: true,
		schema: websiteOriginSchema,
		description: "The website's own origin: canonical and alternate-language links use it."
	},
	PUBLIC_DOWNLOAD_ORIGIN: {
		public: true,
		static: true,
		schema: downloadOriginSchema,
		description:
			'The origin of the bucket that holds the latest release: its manifest and its builds.'
	}
});
