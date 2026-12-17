/**
 * The subtitle settings (AGENTS.md, Player): the preferred language, picked automatically when a
 * video offers it (none: subtitles start off), the one picked for anime instead (English by
 * default, the owner's decision), and the style of our overlay: size, text colour,
 * background colour and opacity, edge, weight and vertical position. Colours come from a fixed
 * palette of `horizon-design` tokens, never a literal. Their stored form is part of the
 * settings' format.
 * @module
 */

import * as v from 'valibot';

/** The sizes, smallest first. */
export const SUBTITLE_SIZES = ['small', 'medium', 'large', 'largest'] as const;
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number];

/** The text colours, each a `horizon-design` token (see `SUBTITLE_COLOUR_TOKENS`). */
export const SUBTITLE_TEXT_COLOURS = ['white', 'yellow', 'blue', 'green'] as const;
export type SubtitleTextColour = (typeof SUBTITLE_TEXT_COLOURS)[number];

/** The background colours. */
export const SUBTITLE_BACKGROUND_COLOURS = ['black', 'white'] as const;
export type SubtitleBackgroundColour = (typeof SUBTITLE_BACKGROUND_COLOURS)[number];

/** The background's opacities: 0 (none) to 1 (opaque, the most readable). */
export const SUBTITLE_BACKGROUND_OPACITIES = [0, 0.25, 0.5, 0.75, 1] as const;
export type SubtitleBackgroundOpacity = (typeof SUBTITLE_BACKGROUND_OPACITIES)[number];

/** The edges around the letters. */
export const SUBTITLE_EDGES = ['none', 'shadow', 'outline'] as const;
export type SubtitleEdge = (typeof SUBTITLE_EDGES)[number];

export const SUBTITLE_WEIGHTS = ['regular', 'bold'] as const;
export type SubtitleWeight = (typeof SUBTITLE_WEIGHTS)[number];

/** The sides of the picture subtitles keep to. */
export type SubtitleSide = 'bottom' | 'top';

/**
 * Where subtitles sit: a side, and how far from it in percent of the picture's height, from 0 to
 * 5 % (`bottom-4`: 4 % above the bottom edge); from the bottom first, then from the top.
 */
export const SUBTITLE_POSITIONS = [
	'bottom-0',
	'bottom-1',
	'bottom-2',
	'bottom-3',
	'bottom-4',
	'bottom-5',
	'top-0',
	'top-1',
	'top-2',
	'top-3',
	'top-4',
	'top-5'
] as const;
export type SubtitlePosition = (typeof SUBTITLE_POSITIONS)[number];

/** The side of `position`. */
export function subtitleSide(position: SubtitlePosition): SubtitleSide {
	return position.startsWith('top') ? 'top' : 'bottom';
}

/** How far from its side `position` sits, in percent of the picture's height. */
export function subtitleOffset(position: SubtitlePosition): number {
	return Number(position.slice(position.indexOf('-') + 1));
}

/** How subtitles look. */
export interface SubtitleStyle {
	readonly size: SubtitleSize;
	readonly textColour: SubtitleTextColour;
	readonly backgroundColour: SubtitleBackgroundColour;
	readonly backgroundOpacity: SubtitleBackgroundOpacity;
	readonly edge: SubtitleEdge;
	readonly weight: SubtitleWeight;
	readonly position: SubtitlePosition;
}

/** The subtitle settings. */
export interface SubtitleSettings {
	/** The language picked automatically (ISO 639-1); none: subtitles start off. */
	readonly subtitleLanguage?: string | undefined;
	/** The language picked automatically for an anime, in place of the one above; none: off. */
	readonly animeSubtitleLanguage?: string | undefined;
	readonly subtitleStyle: SubtitleStyle;
}

/** The languages of the subtitle settings: the preferred one, and the one for anime. */
export type SubtitleLanguages = Pick<
	SubtitleSettings,
	'subtitleLanguage' | 'animeSubtitleLanguage'
>;

/** The style of a new installation: white on a half-opaque black, with a shadow, near the bottom. */
export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
	size: 'medium',
	textColour: 'white',
	backgroundColour: 'black',
	backgroundOpacity: 0.5,
	edge: 'shadow',
	weight: 'regular',
	position: 'bottom-4'
};

/** The subtitle settings of a new installation: subtitles off, except English ones for anime. */
export const DEFAULT_SUBTITLE_SETTINGS: SubtitleSettings = {
	animeSubtitleLanguage: 'en',
	subtitleStyle: DEFAULT_SUBTITLE_STYLE
};

/** The subtitle settings among `settings` (which may hold others). */
export function subtitleSettingsOf(settings: SubtitleSettings): SubtitleSettings {
	const { subtitleLanguage, animeSubtitleLanguage, subtitleStyle } = settings;
	return { subtitleLanguage, animeSubtitleLanguage, subtitleStyle };
}

/** The token behind each colour, drawn in the player's dark theme. */
export const SUBTITLE_COLOUR_TOKENS: Readonly<
	Record<SubtitleTextColour | SubtitleBackgroundColour, string>
> = {
	white: 'var(--on-art)',
	yellow: 'var(--warning)',
	blue: 'var(--info)',
	green: 'var(--success)',
	black: 'var(--sunken)'
};

/** The text's size relative to the medium size. */
export const SUBTITLE_SIZE_SCALES: Readonly<Record<SubtitleSize, number>> = {
	small: 0.75,
	medium: 1,
	large: 1.35,
	largest: 1.75
};

/** Validates an ISO 639-1 language code. */
const languageSchema = v.pipe(v.string(), v.regex(/^[a-z]{2}$/));

/** The schemas of the subtitle settings, within the settings' stored format. */
export const SUBTITLE_SETTINGS_ENTRIES = {
	subtitleLanguage: v.optional(languageSchema),
	animeSubtitleLanguage: v.optional(languageSchema),
	subtitleStyle: v.object({
		size: v.picklist(SUBTITLE_SIZES),
		textColour: v.picklist(SUBTITLE_TEXT_COLOURS),
		backgroundColour: v.picklist(SUBTITLE_BACKGROUND_COLOURS),
		backgroundOpacity: v.picklist(SUBTITLE_BACKGROUND_OPACITIES),
		edge: v.picklist(SUBTITLE_EDGES),
		weight: v.picklist(SUBTITLE_WEIGHTS),
		position: v.picklist(SUBTITLE_POSITIONS)
	})
} as const;

/**
 * The languages the settings offer as the preferred one (ISO 639-1): those the subtitle
 * service lists most, in no particular order (the settings sort them by name).
 */
export const SUBTITLE_LANGUAGES: readonly string[] = [
	'ar',
	'bg',
	'bn',
	'cs',
	'da',
	'de',
	'el',
	'en',
	'es',
	'et',
	'fa',
	'fi',
	'fr',
	'he',
	'hi',
	'hr',
	'hu',
	'id',
	'it',
	'ja',
	'ko',
	'lt',
	'lv',
	'ms',
	'nl',
	'no',
	'pl',
	'pt',
	'ro',
	'ru',
	'sk',
	'sl',
	'sr',
	'sv',
	'th',
	'tr',
	'uk',
	'vi',
	'zh'
];
