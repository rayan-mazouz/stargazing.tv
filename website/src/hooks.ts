/**
 * Hooks of both the prerendering and the browser: `reroute` strips the language prefix from a
 * page's address (`/fr/download` is the route `/download`), so each route serves every language.
 * @module
 */

import type { Reroute } from '@sveltejs/kit/hooks';
import { deLocalizeUrl } from '#lib/i18n/messages/runtime.js';

export const reroute: Reroute = ({ url }) => deLocalizeUrl(url).pathname;
