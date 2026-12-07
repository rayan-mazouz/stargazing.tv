/**
 * The URLs the stream proxy accepts, by the rules' URL and host rules: {@link isAllowedStreamUrl}
 * checks a URL as written, never repairing it.
 * @module
 */

import { STREAM_PROXY_RULES as RULES, wholeMatch } from './rules.ts';

const URL_CHARACTERS = wholeMatch(RULES.url.characters);
const AUTHORITY = wholeMatch(RULES.url.authority);
const LABEL = wholeMatch(RULES.host.label);
const LAST_LABEL = wholeMatch(RULES.host.lastLabel);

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
