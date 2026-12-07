/**
 * The URLs the stream proxy accepts, by the rules' URL and host rules: {@link isAllowedStreamUrl}
 * checks a URL as written, and {@link strictStreamUrl} writes a URL the app is about to send
 * through the proxy in the form the rules accept. The proxies stay strict (they never repair a
 * URL); the app does this once, before asking them.
 * @module
 */

import { STREAM_PROXY_RULES as RULES, wholeMatch } from './rules.ts';

const URL_CHARACTERS = wholeMatch(RULES.url.characters);
const AUTHORITY = wholeMatch(RULES.url.authority);
const LABEL = wholeMatch(RULES.host.label);
const LAST_LABEL = wholeMatch(RULES.host.lastLabel);

/** Why a URL has no strict form: too long once written so, or refused by a rule. */
export type StrictStreamUrlError = 'tooLong' | 'notAllowed';

/** The result of {@link strictStreamUrl}. */
export type StrictStreamUrlResult =
	| { readonly ok: true; readonly value: string }
	| { readonly ok: false; readonly error: StrictStreamUrlError };

/**
 * Whether `host` (as written in a URL) is a public domain name: at least two dotted labels (an
 * optional final dot allowed), the last starting with a letter and not `localhost`. IP addresses
 * in every notation, single-label names and anything under `localhost` are refused.
 */
function isPublicDomainName(host: string): boolean {
	const name = host.toLowerCase().replace(/\.$/, '');
	if (name === '' || name.length > RULES.host.maxLength) return false;
	const labels = name.split('.');
	const last = labels.at(-1) ?? '';
	if (labels.length < RULES.host.minLabels) return false;
	if (!labels.every((label) => LABEL.test(label))) return false;
	return LAST_LABEL.test(last) && !RULES.host.localNames.includes(last);
}

/**
 * Whether `text` is a URL the proxy may contact: written with URL characters only, `https:`, with
 * an authority that is a public domain name and an optional port, and no credentials or fragment.
 * The rules read the URL as written, not as a lenient parser would repair it.
 *
 * @example
 * isAllowedStreamUrl('https://cdn.example.com/a.m3u8'); // true
 * isAllowedStreamUrl('https://127.0.0.1/a.m3u8'); // false
 */
export function isAllowedStreamUrl(text: string): boolean {
	const { maxLength, prefix, maxPort } = RULES.url;
	if (text.length > maxLength || !URL_CHARACTERS.test(text)) return false;
	if (text.slice(0, prefix.length).toLowerCase() !== prefix) return false;
	const [authority = ''] = text.slice(prefix.length).split(/[/?]/, 1);
	const [, host = '', port] = AUTHORITY.exec(authority) ?? [];
	if (port !== undefined && (Number(port) < 1 || Number(port) > maxPort)) return false;
	return isPublicDomainName(host) && URL.canParse(text);
}

/**
 * `character` (one code point of `text`, at `index`) as the strict form writes it: as it is when
 * the rules allow it, or a `%` starting a valid escape; otherwise percent-encoded as UTF-8 (a lone
 * surrogate as U+FFFD, as `URL` does).
 */
function strictCharacter(character: string, text: string, index: number): string {
	const allowed =
		character === '%'
			? URL_CHARACTERS.test(text.slice(index, index + 3))
			: URL_CHARACTERS.test(character);
	return allowed ? character : encodeURIComponent(character.toWellFormed());
}

/**
 * `url`, a URL the app is about to send through the stream proxy, in the form the proxies accept
 * ({@link isAllowedStreamUrl}): its fragment dropped (it never reaches a host), and every
 * character the rules don't allow percent-encoded, a `%` that starts no valid escape included (as
 * `%25`), valid escapes left as they are. It names the same file: hosts decode an escape to the
 * character it replaces. `URL`'s `href` leaves some of those characters as they are (`|`, `[`,
 * `]`, `{`, `}`, `` ` ``, `^`, a broken escape), so a URL telescope builds may need this. Fails
 * when the URL breaks a rule no encoding fixes (not `https:`, an IP address, `localhost`, a bad
 * port, credentials), or grows too long.
 *
 * @example
 * strictStreamUrl('https://cdn.example.com/a|b.m3u8#t=1'); // { ok: true, value: 'https://cdn.example.com/a%7Cb.m3u8' }
 * strictStreamUrl('https://127.0.0.1/a.m3u8'); // { ok: false, error: 'notAllowed' }
 */
export function strictStreamUrl(url: string): StrictStreamUrlResult {
	const [withoutFragment = ''] = url.split('#', 1);
	let strict = '';
	let index = 0;
	for (const character of withoutFragment) {
		strict += strictCharacter(character, withoutFragment, index);
		index += character.length;
	}
	if (strict.length > RULES.url.maxLength) return { ok: false, error: 'tooLong' };
	if (!isAllowedStreamUrl(strict)) return { ok: false, error: 'notAllowed' };
	return { ok: true, value: strict };
}
