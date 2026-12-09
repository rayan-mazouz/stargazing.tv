/**
 * The app's environment variables, declared for SvelteKit: all public and static, so they are
 * inlined at build time and read from `$app/env/public`. Each is validated by the same schema
 * the content security policy is built with (see `#lib/configuration/public-configuration`).
 * @module
 */

import { defineEnvVars } from '@sveltejs/kit/env';
import {
	downloadOriginSchema,
	originSchema,
	tmdbApiKeySchema
} from '#lib/configuration/public-configuration.ts';

/** The variables SvelteKit exposes through `$app/env/public`. */
export const variables = defineEnvVars({
	PUBLIC_WEBSITE_ORIGIN: {
		public: true,
		static: true,
		schema: originSchema,
		description: "The website's origin: invite links point here."
	},
	PUBLIC_DOWNLOAD_ORIGIN: {
		public: true,
		static: true,
		schema: downloadOriginSchema,
		description:
			'The origin of the download bucket, the only place an update may be downloaded from (by the shells, never the page).'
	},
	PUBLIC_BACKEND_ORIGIN: {
		public: true,
		static: true,
		schema: originSchema,
		description: 'The origin of our backend Worker (watch-together rooms).'
	},
	PUBLIC_TMDB_API_KEY: {
		public: true,
		static: true,
		schema: tmdbApiKeySchema,
		description: "TMDB's API key, public by design: it identifies the app to TMDB, not a user."
	}
});
