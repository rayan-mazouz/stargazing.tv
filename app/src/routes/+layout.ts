/**
 * The root layout: the app is a single-page app, rendered in the browser only, with no page
 * prerendered (the static build serves `index.html` for every path). Its `load` function creates
 * the app's services once: it depends on nothing, so SvelteKit never runs it again (the app never
 * calls `invalidateAll`, which would).
 * @module
 */

import { createAppServices } from '#lib/shell/app-services.ts';
import type { LayoutLoad } from './$types';

export const ssr = false;
export const prerender = false;

export const load: LayoutLoad = async () => ({ services: await createAppServices() });
