/**
 * Telling whether a title a provider lists by name is the one TMDB describes: Rigel's and Capella's
 * services know titles by their own ids, found by searching a name, and many titles share a name
 * (remakes, adaptations, unrelated works). A result is taken only when its name, kind, year and
 * countries agree with TMDB's (`TitleHints`); anything doubtful is left out, since playing the
 * wrong title is worse than playing nothing.
 *
 * @module
 */
import type { TitleHints } from './media.ts';

/**
 * How many years a provider's year may differ from TMDB's: release dates differ by country, and
 * a December release is often listed the next year.
 */
export const YEAR_TOLERANCE = 1;

/**
 * How far a provider's runtime may be from TMDB's, as a share of TMDB's: another cut (extended,
 * without credits) stays within it, a different work rarely does.
 */
export const RUNTIME_TOLERANCE_SHARE = 0.3;

/** The least difference allowed, in seconds, so short episodes keep some room. */
export const RUNTIME_TOLERANCE_MIN_SECONDS = 5 * 60;

/**
 * A title name in a form two spellings of it share: lower case, without accents on Latin letters,
 * punctuation or a trailing year in brackets, `&` read as "and", spaces collapsed. "Love, Death &
 * Robots" and "love death and robots" give the same; other scripts keep their marks (a Japanese
 * voicing mark changes the word), and those without case (Korean, Chinese) stay as they are.
 */
export function normalizedTitle(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
		.normalize('NFC')
		.toLowerCase()
		.replace(/\s*\(\d{4}\)\s*$/u, '')
		.replaceAll('&', ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/** Whether `name` is TMDB's name of the title, or its original name. */
export function namesTitle(name: string, title: TitleHints): boolean {
	const normalized = normalizedTitle(name);
	if (normalized === '') return false;
	return [title.name, title.originalName].some(
		(candidate) => candidate !== undefined && normalizedTitle(candidate) === normalized
	);
}

/** The year in brackets that ends a name, as some services write remakes: "Train (2024)" gives 2024. */
export function yearInName(name: string): number | undefined {
	const match = /\((\d{4})\)\s*$/u.exec(name);
	return match === null ? undefined : Number(match[1]);
}

/** Whether a provider's `year` agrees with TMDB's (within `YEAR_TOLERANCE`); true when either is unknown. */
export function yearsAgree(year: number | undefined, title: TitleHints): boolean {
	if (year === undefined || title.year === undefined) return true;
	return Math.abs(year - title.year) <= YEAR_TOLERANCE;
}

/**
 * Whether a provider's runtime agrees with TMDB's (see `RUNTIME_TOLERANCE_SHARE`); true when
 * either is unknown (TMDB's 0 included).
 */
export function runtimesAgree(seconds: number | undefined, runtime: number | undefined): boolean {
	if (seconds === undefined || runtime === undefined || runtime === 0 || seconds <= 0) return true;
	const tolerance = Math.max(runtime * RUNTIME_TOLERANCE_SHARE, RUNTIME_TOLERANCE_MIN_SECONDS);
	return Math.abs(seconds - runtime) <= tolerance;
}

/** UTC year of a time in milliseconds since the epoch; `undefined` for anything else. */
export function yearOfTime(milliseconds: unknown): number | undefined {
	if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds)) return undefined;
	const year = new Date(milliseconds).getUTCFullYear();
	return Number.isNaN(year) ? undefined : year;
}

/** Country names the services write differently from `Intl.DisplayNames`' English names. */
const COUNTRY_ALIASES: ReadonlyMap<string, string> = new Map([
	['hong kong', 'HK'],
	['macau', 'MO'],
	['korea', 'KR'],
	['usa', 'US'],
	['uk', 'GB'],
	// Its English name changed in 2022; ICU's data follows at its own pace.
	['turkey', 'TR'],
	['türkiye', 'TR']
]);

let countryCodesByName: ReadonlyMap<string, string> | undefined;

/** Every ISO 3166-1 code by its English name (`Intl.DisplayNames`), built on first use. */
function countryCodes(): ReadonlyMap<string, string> {
	if (countryCodesByName !== undefined) return countryCodesByName;
	const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
	const codes = new Map(COUNTRY_ALIASES);
	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	for (const first of letters) {
		for (const second of letters) {
			const code = first + second;
			const name = names.of(code);
			if (name !== undefined && name !== code) codes.set(name.toLowerCase(), code);
		}
	}
	countryCodesByName = codes;
	return codes;
}

/** The ISO 3166-1 code of a country's English name ("South Korea" gives "KR"); `undefined` when unknown. */
export function countryCode(name: string): string | undefined {
	return countryCodes().get(name.trim().toLowerCase());
}

/**
 * Whether a provider's countries, by English name, agree with TMDB's: they share one. True when
 * either side names none, or none of the provider's is known: countries only rule a title out.
 */
export function countriesAgree(names: readonly string[], title: TitleHints): boolean {
	const codes = names.flatMap((name) => countryCode(name) ?? []);
	if (codes.length === 0 || title.countries.length === 0) return true;
	return codes.some((code) => title.countries.includes(code));
}
