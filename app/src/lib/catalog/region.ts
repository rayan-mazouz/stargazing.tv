/**
 * The user's region (an ISO 3166-1 country code), which decides which release date and which
 * content rating of a title apply to them. It comes from the user's languages, the only hint the
 * app has without asking: `fr-CA` is Canada, and a language alone (`fr`) its most likely region.
 * @module
 */

import * as v from 'valibot';

/** Validates a region code: two upper-case letters (ISO 3166-1 alpha-2), as TMDB uses them. */
export const regionCodeSchema = v.pipe(v.string(), v.regex(/^[A-Z]{2}$/), v.brand('RegionCode'));

/** An ISO 3166-1 alpha-2 country code, such as `US` or `FR`. */
export type RegionCode = v.InferOutput<typeof regionCodeSchema>;

/** The region used when no language names one: TMDB's own default, matching `language=en-US`. */
export const DEFAULT_REGION: RegionCode = v.parse(regionCodeSchema, 'US');

/**
 * The region of the first of `locales` (BCP 47 language tags, as `navigator.languages` lists
 * them) that names or implies a country, or {@link DEFAULT_REGION}. Invalid tags and regions
 * that aren't countries (`es-419`, Latin America) are skipped.
 *
 * @example
 * regionFromLocales(['fr-CA', 'en-US']); // 'CA'
 * regionFromLocales(['de']); // 'DE', German's most likely region
 * regionFromLocales(['es-419', 'en-GB']); // 'GB'
 * regionFromLocales([]); // 'US'
 */
export function regionFromLocales(locales: readonly string[]): RegionCode {
	for (const tag of locales) {
		const region = regionOfTag(tag);
		if (region !== undefined) return region;
	}
	return DEFAULT_REGION;
}

function regionOfTag(tag: string): RegionCode | undefined {
	let locale: Intl.Locale;
	try {
		locale = new Intl.Locale(tag).maximize();
	} catch {
		// `Intl.Locale` throws a RangeError on a malformed tag: skip it, as an unknown one.
		return undefined;
	}
	const parsed = v.safeParse(regionCodeSchema, locale.region);
	return parsed.success ? parsed.output : undefined;
}
