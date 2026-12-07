/**
 * The root layout's options: every page is prerendered when the website is built, except the
 * invite pages, which are rendered in the browser (see `together/[code=roomCode]/+page.ts`).
 * @module
 */

export const prerender = true;
