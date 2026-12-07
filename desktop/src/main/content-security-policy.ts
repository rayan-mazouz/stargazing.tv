/**
 * The content security policy the `app` scheme sends as a header with every response. It is the
 * very policy SvelteKit wrote into the built `index.html` (`app/vite.config.ts`, built from the
 * public configuration), read back at start, so the header and the page can never drift. As a
 * header it also covers what a `<meta>` tag can't: worker scripts (which take their policy from
 * their own response) and `frame-ancestors`.
 * @module
 */

/** The `<meta>` tag SvelteKit writes, with the policy in its `content` attribute. */
const POLICY_META_PATTERN = /<meta http-equiv="content-security-policy" content="([^"]*)">/gi;

/** The characters SvelteKit escapes in an attribute value, and what they stand for. */
const ATTRIBUTE_ENTITIES: Readonly<Record<string, string>> = {
	'&amp;': '&',
	'&quot;': '"',
	'&#39;': "'",
	'&lt;': '<',
	'&gt;': '>'
};

/**
 * The policy in the built `index.html`, or `undefined` unless the page holds exactly one policy
 * tag with a `default-src` directive (a build that lost its policy must not start).
 *
 * @example
 * policyFromIndexHtml(`<meta http-equiv="content-security-policy" content="default-src 'none'">`);
 * // "default-src 'none'"
 */
export function policyFromIndexHtml(html: string): string | undefined {
	const matches = [...html.matchAll(POLICY_META_PATTERN)];
	if (matches.length !== 1) return undefined;
	const content = matches[0]?.[1];
	if (content === undefined) return undefined;
	const policy = content.replace(
		/&(?:amp|quot|#39|lt|gt);/g,
		(entity) => ATTRIBUTE_ENTITIES[entity] ?? entity
	);
	return policy.split(';').some((directive) => directive.trim().startsWith('default-src '))
		? policy
		: undefined;
}

/**
 * The header's policy: the page's, plus `frame-ancestors 'none'` (no page may frame the app; the
 * directive is ignored in a `<meta>` tag, so only the header can carry it).
 */
export function headerPolicy(pagePolicy: string): string {
	return `${pagePolicy}; frame-ancestors 'none'`;
}
