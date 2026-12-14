/**
 * The audio of Vega's versions: the title's own language (`original`, counted as Japanese) or an
 * English dub. Apart from `playable-stream.ts`, which loads telescope, so the settings can name
 * them without it.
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
