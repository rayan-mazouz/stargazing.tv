/**
 * The app's environment variables, declared for SvelteKit: all public and static, so they are
 * inlined at build time and read from `$app/env/public`. Each is validated by the same schema
 * the content security policy is built with (see `#lib/configuration/public-configuration`).
 * @module
 */

import { defineEnvVars } from '@sveltejs/kit/env';
import { originSchema } from '#lib/configuration/public-configuration.ts';

/** The variables SvelteKit exposes through `$app/env/public`. */
export const variables = defineEnvVars({
	PUBLIC_WEBSITE_ORIGIN: {
		public: true,
		static: true,
		schema: originSchema,
		description: "The website's origin: invite links and the Android update feed point here."
	},
	PUBLIC_STREAMX_API_BASE: {
		public: true,
		static: true,
		schema: originSchema,
		description: 'The origin of the streamx-api instance that serves titles, people and images.'
	},
	PUBLIC_BACKEND_ORIGIN: {
		public: true,
		static: true,
		schema: originSchema,
		description: 'The origin of our backend Worker (watch-together rooms).'
	}
});
