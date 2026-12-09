/**
 * The name of a downloaded file, built by the app from the title (AGENTS.md, Downloads), never
 * taken from outside: "Inception (2010)" for a movie, "Breaking Bad - S01E02 - Cat's in the Bag"
 * for an episode, as media players and libraries read them. Characters no file name may hold are
 * removed, and the name is cut to a length every system accepts; the shell adds the extension.
 * @module
 */

import {
	FORBIDDEN_NAME_CHARACTERS,
	isDownloadBaseName,
	MAXIMUM_BASE_NAME_LENGTH
} from '@stargazing/bridge/download-names';

/** What a download is named after. */
export type DownloadName =
	| { readonly kind: 'movie'; readonly title: string; readonly year: number | undefined }
	| {
			readonly kind: 'episode';
			readonly series: string;
			readonly season: number;
			readonly episode: number;
			readonly episodeName: string | undefined;
	  };

/** The name used when nothing of the title is left once cleaned. */
const FALLBACK_NAME = 'stargazing.tv';

/** A season or episode number on two digits at least ("S01E02", "S12E104"). */
function twoDigits(number: number): string {
	return String(number).padStart(2, '0');
}

/** `text` as one line usable in a file name, cut to `maximum` code units at a character's edge. */
function cleaned(text: string, maximum = MAXIMUM_BASE_NAME_LENGTH): string {
	let name = text
		.toWellFormed()
		.replace(FORBIDDEN_NAME_CHARACTERS, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (name.length > maximum) {
		// Cut at `maximum` code units, never between the two halves of a character.
		name = name.slice(0, maximum).replace(/[\ud800-\udbff]$/, '');
	}
	// A name may not start with a dot (hidden) nor end with one or with a space (Windows drops them).
	return name.replace(/^[.\s]+|[.\s]+$/g, '');
}

/** The base name of a download, without its extension: always a valid one. */
export function downloadBaseName(name: DownloadName): string {
	const built =
		name.kind === 'movie'
			? cleaned(name.year === undefined ? name.title : `${name.title} (${String(name.year)})`)
			: cleaned(
					[
						cleaned(name.series),
						`S${twoDigits(name.season)}E${twoDigits(name.episode)}`,
						...(name.episodeName === undefined ? [] : [cleaned(name.episodeName)])
					]
						.filter((part) => part !== '')
						.join(' - ')
				);
	if (isDownloadBaseName(built)) return built;
	// A device name ("CON") or nothing left: the name still says what it is.
	const fallback = cleaned(`${built} ${FALLBACK_NAME}`);
	return isDownloadBaseName(fallback) ? fallback : FALLBACK_NAME;
}
