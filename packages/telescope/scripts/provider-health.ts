/**
 * The verdict of the live provider check (`check-providers.ts`) on the providers themselves:
 * from every listed provider's reports on the reference titles, what fails Daily maintenance
 * (so GitHub emails the owner) and what is only a warning. A pure function, unit-tested; the
 * script does the requests.
 *
 * @module
 */
import type { ProviderReport } from '../src/index.ts';
import { VEGA_PROVIDERS } from '../src/vega.ts';
import { VERIFIED_PROVIDERS } from '../src/verified-providers.ts';

/**
 * The providers held to the verified ones' standard: the stream API's verified providers, and
 * telescope's own (Vega's), which the site doesn't list.
 */
const VEGA_NAMES: readonly string[] = VEGA_PROVIDERS.map(({ name }) => name);
const CHECKED_PROVIDERS: readonly string[] = [...VERIFIED_PROVIDERS, ...VEGA_NAMES];

/**
 * Providers the site lists that are known not to be verified, so their presence alone isn't
 * news. Sirius has failed every request (HTTP 500 or no answer) since December 2026 and has
 * never served a stream; Altair was listed in December 2026 and answers every lookup with
 * HTTP 500.
 */
export const KNOWN_UNVERIFIED_PROVIDERS: readonly string[] = Object.freeze(['Sirius', 'Altair']);

/** What the check concludes about the providers: errors fail the run, warnings don't. */
export interface ProviderVerdict {
	readonly errors: readonly string[];
	readonly warnings: readonly string[];
}

/**
 * Judges the providers from the names the site lists and every report on the reference titles
 * (all of them out for years), Vega's included, which are judged as verified ones but never
 * listed by the site.
 *
 * Errors:
 * - a verified provider is `outdated` or `blocked` (the check runs outside a browser, where the
 *   playback headers do apply, so the site changed and the library needs updating), takes a
 *   reference title for a placeholder, has none of the reference titles, or is no longer listed;
 * - a provider outside the verified list serves a reference title: check it and add it to
 *   `VERIFIED_PROVIDERS`;
 * - the site lists a provider that is neither verified nor in `KNOWN_UNVERIFIED_PROVIDERS`, or
 *   one named like Vega's, which telescope would then confuse.
 *
 * Warnings: a verified provider `failed` (usually a temporary outage), an unverified one is
 * `outdated` or `blocked` (it may have started answering), or a known unverified provider is no
 * longer listed.
 */
export function judgeProviders(
	listed: readonly string[],
	reports: readonly ProviderReport[]
): ProviderVerdict {
	const errors: string[] = [];
	const warnings: string[] = [];
	const names = [...new Set([...listed, ...reports.map((report) => report.provider)])].sort();

	for (const name of names) {
		const own = reports.filter((report) => report.provider === name);
		const serves = own.some((report) => report.status === 'available');
		if (CHECKED_PROVIDERS.includes(name)) {
			for (const report of own) {
				if (report.status === 'outdated' || report.status === 'blocked') {
					errors.push(`${name} is ${report.status}: ${report.reason}`);
				} else if (report.status === 'unreleased') {
					errors.push(`${name} takes a reference title for a placeholder: ${report.reason}`);
				} else if (report.status === 'failed') {
					warnings.push(`${name} failed: ${report.reason}`);
				}
			}
			if (!serves) errors.push(`${name} has none of the reference titles`);
			continue;
		}
		if (serves) {
			errors.push(
				`${name} serves the reference titles but isn't verified: check its streams, then add it to VERIFIED_PROVIDERS`
			);
		} else if (!KNOWN_UNVERIFIED_PROVIDERS.includes(name)) {
			errors.push(
				`New provider "${name}": check it, then add it to VERIFIED_PROVIDERS or KNOWN_UNVERIFIED_PROVIDERS`
			);
		}
		for (const report of own) {
			if (report.status === 'outdated' || report.status === 'blocked') {
				warnings.push(`${name} (not verified) is ${report.status}: ${report.reason}`);
			}
		}
	}

	for (const name of VEGA_NAMES.filter((own) => listed.includes(own))) {
		errors.push(
			`The site lists a provider named "${name}", like one of telescope's own: rename telescope's in vega.ts`
		);
	}
	for (const name of VERIFIED_PROVIDERS.filter((verified) => !listed.includes(verified))) {
		errors.push(`${name} is no longer listed by the site`);
	}
	for (const name of KNOWN_UNVERIFIED_PROVIDERS.filter((known) => !listed.includes(known))) {
		warnings.push(
			`${name} is no longer listed by the site: remove it from KNOWN_UNVERIFIED_PROVIDERS`
		);
	}
	return { errors, warnings };
}
