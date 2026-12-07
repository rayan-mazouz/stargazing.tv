/**
 * Maps `app://stargazing/…` paths to the bundled app's files: never outside the app's folder,
 * whatever the path holds (`..`, encoded separators, backslashes), and with the content type
 * each file is served with.
 * @module
 */

import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

/** Content types by file extension, for every kind of file the app's build holds. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.webmanifest': 'application/manifest+json; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.svg': 'image/svg+xml',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.wasm': 'application/wasm'
};

/** The content type of `file`, by its extension; unknown kinds are opaque bytes. */
export function contentTypeOf(file: string): string {
	return CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * The file under `root` that the URL path `pathname` names, or `undefined` when the path can't
 * be decoded, holds a NUL or a backslash, or leads outside `root`. `/` names `index.html`.
 *
 * @example
 * appFilePath('/srv/app', '/_app/version.json'); // '/srv/app/_app/version.json'
 * appFilePath('/srv/app', '/%2e%2e/secret'); // undefined
 */
export function appFilePath(root: string, pathname: string): string | undefined {
	let decoded: string;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return undefined;
	}
	if (!decoded.startsWith('/') || decoded.includes('\0') || decoded.includes('\\'))
		return undefined;
	const file = resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`);
	const inside = relative(root, file);
	if (inside === '' || isAbsolute(inside) || inside === '..' || inside.startsWith(`..${sep}`)) {
		return undefined;
	}
	return file;
}

/**
 * Whether a path that names no file should get the app's `index.html`: a route of the
 * single-page app, rather than a missing asset (any path whose last segment has an extension),
 * which must be a 404, never HTML in place of a script.
 */
export function isAppRoute(pathname: string): boolean {
	const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
	return !lastSegment.includes('.');
}
