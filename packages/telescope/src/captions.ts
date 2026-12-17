/**
 * Captions a provider serves with its own stream, read from its reply (the
 * stream API's, or Vega's sources). Unlike the files `getSubtitles` lists,
 * they are made for that provider's files, so they are timed to the cut that
 * plays.
 *
 * @module
 */
import * as v from 'valibot';
import { HttpsUrlSchema } from './schemas.ts';
import type { SubtitleFormat } from './subtitles.ts';

/**
 * A caption file a provider serves with its stream.
 *
 * Fetch it like a segment, with the stream's `headers`: Light's and Nebula's
 * hosts refuse it without them. Polaris's URLs carry a token that expires
 * after about an hour, like its playlist's.
 */
export interface Caption {
	readonly url: string;
	/**
	 * ISO 639-1 code ("en", "pt", …), from the provider's code or, when it
	 * gives "und" (Polaris does for some), from the language named in the
	 * file name. `undefined` when neither tells.
	 */
	readonly language: string | undefined;
	/**
	 * The provider's name for the file: its file name without the extension,
	 * e.g. "sub-en-sdh" (Light), "sub_eng_2" (Nebula), "portuguese_br"
	 * (Polaris), or the label it gives, e.g. "English 2", "Portuguese
	 * (Portuguese - (Brazilian))" (Vega). Tells apart several files of one
	 * language, such as European and Brazilian Portuguese; show `language` as
	 * the track's name.
	 */
	readonly label: string;
	readonly format: SubtitleFormat;
	/** True for captions for the deaf and hard of hearing ("SDH" or "CC" in the file name). */
	readonly hearingImpaired: boolean;
}

/** One entry of a reply's `captions`. */
const CaptionEntrySchema = v.object({
	url: HttpsUrlSchema,
	type: v.picklist(['vtt', 'srt']),
	language: v.optional(v.unknown())
});

/** A language code as providers give them: ISO 639-1, maybe with a region ("pt-br"). */
const LANGUAGE_CODE_PATTERN = /^([a-z]{2})(?:[-_][a-z0-9]{2,8})*$/i;

/** Words of a file name that mark captions for the deaf and hard of hearing. */
export const HEARING_IMPAIRED_WORDS = new Set(['sdh', 'cc']);

/**
 * ISO 639-1 codes of the English language names Polaris uses in its file
 * names ("albanian.vtt", "chinese_simplified.vtt"), for the files it marks
 * "und".
 */
const LANGUAGE_CODES_BY_NAME: ReadonlyMap<string, string> = new Map([
	['albanian', 'sq'],
	['arabic', 'ar'],
	['basque', 'eu'],
	['bengali', 'bn'],
	['bosnian', 'bs'],
	['bulgarian', 'bg'],
	['catalan', 'ca'],
	['chinese', 'zh'],
	['croatian', 'hr'],
	['czech', 'cs'],
	['danish', 'da'],
	['dutch', 'nl'],
	['english', 'en'],
	['estonian', 'et'],
	['filipino', 'tl'],
	['finnish', 'fi'],
	['french', 'fr'],
	['galician', 'gl'],
	['german', 'de'],
	['greek', 'el'],
	['hebrew', 'he'],
	['hindi', 'hi'],
	['hungarian', 'hu'],
	['icelandic', 'is'],
	['indonesian', 'id'],
	['italian', 'it'],
	['japanese', 'ja'],
	['korean', 'ko'],
	['latvian', 'lv'],
	['lithuanian', 'lt'],
	['macedonian', 'mk'],
	['malay', 'ms'],
	['norwegian', 'no'],
	['persian', 'fa'],
	['polish', 'pl'],
	['portuguese', 'pt'],
	['romanian', 'ro'],
	['russian', 'ru'],
	['serbian', 'sr'],
	['slovak', 'sk'],
	['slovenian', 'sl'],
	['spanish', 'es'],
	['swedish', 'sv'],
	['tagalog', 'tl'],
	['thai', 'th'],
	['turkish', 'tr'],
	['ukrainian', 'uk'],
	['urdu', 'ur'],
	['vietnamese', 'vi']
]);

/**
 * Reads the `captions` of a stream API reply,
 * `[{ type: "vtt", id: "en", url: "https://…/sub-en.vtt", language: "en" }]`.
 * Best effort: an entry without an `https:` URL or in a format other than
 * WebVTT or SRT is left out, and anything but an array gives no captions,
 * since captions never decide whether the stream plays.
 */
export function parseCaptions(entries: unknown): readonly Caption[] {
	if (!Array.isArray(entries)) return [];
	const captions: Caption[] = [];
	for (const value of entries) {
		const entry = v.safeParse(CaptionEntrySchema, value);
		if (!entry.success) continue;
		const { url, type: format, language } = entry.output;
		const label = fileNameWithoutExtension(url) || 'captions';
		const words = label.toLowerCase().split(/[^a-z]+/);
		captions.push({
			url,
			language: languageFromCode(language) ?? languageFromWords(words),
			label,
			format,
			hearingImpaired: words.some((word) => HEARING_IMPAIRED_WORDS.has(word))
		});
	}
	return captions;
}

function languageFromCode(code: unknown): string | undefined {
	if (typeof code !== 'string') return undefined;
	return LANGUAGE_CODE_PATTERN.exec(code)?.[1]?.toLowerCase();
}

/** The ISO 639-1 code of the first word of `words` that is an English language name. */
export function languageFromWords(words: readonly string[]): string | undefined {
	for (const word of words) {
		const code = LANGUAGE_CODES_BY_NAME.get(word);
		if (code !== undefined) return code;
	}
	return undefined;
}

/**
 * An ISO 639-1 or 639-2 code as ISO 639-1: `Intl.Locale` maps the three-letter codes (`kor` to
 * `ko`) and the old ones (`iw` to `he`). `undefined` for anything else, `und` included.
 */
export function languageOfCode(code: string | undefined): string | undefined {
	if (code === undefined || !/^[a-z]{2,3}$/i.test(code)) return undefined;
	try {
		const language = new Intl.Locale(code.toLowerCase()).language;
		return /^[a-z]{2}$/.test(language) ? language : undefined;
	} catch {
		return undefined;
	}
}

/** "https://host/subtitles/sub-en-sdh.vtt?token=…" gives "sub-en-sdh". */
function fileNameWithoutExtension(url: string): string {
	const fileName = new URL(url).pathname.split('/').pop() ?? '';
	let decoded = fileName;
	try {
		decoded = decodeURIComponent(fileName);
	} catch {
		// A malformed escape: keep the name as written.
	}
	return decoded.replace(/\.[^.]*$/, '');
}
