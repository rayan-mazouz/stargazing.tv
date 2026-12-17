/**
 * The audio of Vega's versions: the title's own language (`original`, counted as Japanese) or an
 * English dub; and the audio languages the "Audio language" setting offers. Apart from
 * `playable-stream.ts`, which loads telescope, so the settings can name them without it.
 * @module
 */

/** The audio in a stream's segments, when its provider says (Vega's versions). */
export const STREAM_AUDIOS = ['original', 'englishDub'] as const;

/** See `STREAM_AUDIOS`. */
export type StreamAudio = (typeof STREAM_AUDIOS)[number];

/**
 * The language each audio counts as (ISO 639-1), which names it in the menus: the owner counts
 * Vega's original version as Japanese.
 */
export const STREAM_AUDIO_LANGUAGES: Readonly<Record<StreamAudio, string>> = {
	original: 'ja',
	englishDub: 'en'
};

/**
 * The languages the "Audio language" setting offers (ISO 639-1): those the providers dub into
 * (Rigel's tracks, the French-dubbed providers), in no particular order (the settings sort them by
 * name).
 */
export const AUDIO_LANGUAGES = [
	'ar',
	'de',
	'en',
	'es',
	'fr',
	'hi',
	'id',
	'it',
	'ja',
	'ko',
	'pl',
	'pt',
	'ru',
	'ta',
	'te',
	'th',
	'tr',
	'vi',
	'zh'
] as const;

/** See `AUDIO_LANGUAGES`. */
export type AudioLanguage = (typeof AUDIO_LANGUAGES)[number];

/** The "Audio language" setting's default: English plays first (the owner's decision). */
export const DEFAULT_AUDIO_LANGUAGE: AudioLanguage = 'en';
