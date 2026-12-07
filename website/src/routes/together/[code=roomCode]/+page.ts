/**
 * The invite page's options. It can't be prerendered (any room code is a page), so it is rendered
 * in the browser, from the shell `invite.html` that Cloudflare Pages serves for every
 * `/together/*` and `/fr/together/*` address (`_redirects`, from `src/lib/releases/redirects.ts`).
 * @module
 */

export const prerender = false;
export const ssr = false;
