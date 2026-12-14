/**
 * The subtitles of the video playing: which file shows (off, one of the list, or a file the user
 * opened), its cues once read, and the timing offset, all for the current video only. The
 * preferred language from the settings is picked automatically once per video, unless the user
 * chose first. A language shows its best file; when a file can't be read, the next files of the
 * language are tried, and when none can, the subtitles stay off with the error, never touching
 * playback.
 * @module
 */

import { failure } from '#lib/result.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import {
	groupByLanguage,
	MAXIMUM_SUBTITLE_TRIES,
	preferredSources,
	type SubtitleSource
} from '#lib/streams/subtitle-sources.ts';
import type { SubtitleCue } from './subtitle-cues.ts';
import {
	fetchSubtitleFile,
	readLocalSubtitleFile,
	type SubtitleFileError,
	type SubtitleFileResult
} from './subtitle-file.ts';
import { shiftSubtitleOffset, SubtitleTimeline } from './subtitle-timing.ts';

/**
 * What shows: nothing, a language of the list (`sources`, its files best first, the first that
 * can be read showing), or a file opened from the device (by its name).
 */
export type SubtitleChoice =
	| { readonly kind: 'off' }
	| {
			readonly kind: 'language';
			readonly language: string;
			readonly sources: readonly SubtitleSource[];
	  }
	| { readonly kind: 'file'; readonly name: string };

/** Where the chosen file stands. */
export type SubtitleStatus =
	| { readonly kind: 'off' }
	| { readonly kind: 'loading' }
	| { readonly kind: 'showing' }
	| { readonly kind: 'failed'; readonly error: SubtitleFileError };

const OFF: SubtitleChoice = { kind: 'off' };

/** The current video's subtitles. */
export class SubtitleTrack {
	#choice = $state.raw<SubtitleChoice>(OFF);
	#status = $state.raw<SubtitleStatus>({ kind: 'off' });
	#timeline = $state.raw<SubtitleTimeline | undefined>();
	#offset = $state(seconds(0));
	/** The file showing, when it is one of the offered ones (a device's file hasn't an id's source). */
	#showingSource = $state.raw<SubtitleSource | undefined>();
	/** The last file shown, which the subtitles shortcut turns back on. */
	#lastChoice: SubtitleChoice = OFF;
	/** Whether the user chose for this video, which ends automatic picking. */
	#chosenByUser = false;
	#controller: AbortController | undefined;

	get choice(): SubtitleChoice {
		return this.#choice;
	}
	get status(): SubtitleStatus {
		return this.#status;
	}
	/** The file showing, when it is one of the offered ones: the panel marks it chosen. */
	get showingSource(): SubtitleSource | undefined {
		return this.#showingSource;
	}
	/** The timing offset: positive shows the cues later. */
	get offset(): Seconds {
		return this.#offset;
	}

	/** The cues showing at `position` of the video. */
	cuesAt(position: Seconds): readonly SubtitleCue[] {
		return this.#timeline?.cuesAt(position, this.#offset) ?? [];
	}

	/** Shows the language whose files are `sources` (best first), chosen by the user. */
	select(language: string, sources: readonly SubtitleSource[]): void {
		this.#chosenByUser = true;
		this.#showLanguage(language, sources);
	}

	/**
	 * Shows `source`, the user's pick among its language's files: the language's other files
	 * follow as the fallbacks, when the picked one can't be read.
	 */
	selectFile(source: SubtitleSource, sources: readonly SubtitleSource[]): void {
		this.#chosenByUser = true;
		const others = sources.filter((candidate) => candidate.id !== source.id);
		this.#showLanguage(source.language, [source, ...others]);
	}

	/** Shows a file the user opened from the device. */
	loadFile(file: File): void {
		this.#chosenByUser = true;
		this.#show({ kind: 'file', name: file.name }, () => readLocalSubtitleFile(file));
	}

	/** Turns the subtitles off, as the user asked. */
	off(): void {
		this.#chosenByUser = true;
		this.#clear();
	}

	/**
	 * The subtitles shortcut: off when on; otherwise the last file shown, else the preferred
	 * language's, else the first offered.
	 */
	toggle(sources: readonly SubtitleSource[], language: string | undefined): void {
		if (this.#choice.kind !== 'off') {
			this.off();
			return;
		}
		const last = this.#lastChoice;
		if (last.kind === 'language') {
			this.select(last.language, last.sources);
			return;
		}
		const preferred = preferredSources(sources, language);
		const [best] = preferred;
		if (best !== undefined) {
			this.select(best.language, preferred);
			return;
		}
		const first = groupByLanguage(sources)[0];
		if (first !== undefined) this.select(first.language, first.sources);
	}

	/** Picks the preferred language among `sources`, unless the user chose or one shows. */
	autoPick(sources: readonly SubtitleSource[], language: string | undefined): void {
		if (this.#chosenByUser || this.#choice.kind !== 'off') return;
		const preferred = preferredSources(sources, language);
		const [best] = preferred;
		if (best !== undefined) this.#showLanguage(best.language, preferred);
	}

	/** Moves the timing by `steps` steps of 0.1 s (negative: earlier). */
	shiftOffset(steps: number): void {
		this.#offset = shiftSubtitleOffset(this.#offset, steps);
	}

	resetOffset(): void {
		this.#offset = seconds(0);
	}

	/** A new video: subtitles off, no offset, automatic picking again. */
	reset(): void {
		this.#clear();
		this.#lastChoice = OFF;
		this.#chosenByUser = false;
		this.#offset = seconds(0);
	}

	/** Stops reading the file. */
	dispose(): void {
		this.#controller?.abort();
	}

	/** Shows the first of `sources` that can be read, {@link MAXIMUM_SUBTITLE_TRIES} tried at most. */
	#showLanguage(language: string, sources: readonly SubtitleSource[]): void {
		this.#show({ kind: 'language', language, sources }, async (signal) => {
			let result: SubtitleFileResult = failure({ kind: 'invalid' });
			for (const source of sources.slice(0, MAXIMUM_SUBTITLE_TRIES)) {
				result = await fetchSubtitleFile(source, signal);
				if (result.ok) this.#showingSource = source;
				if (result.ok || signal.aborted) return result;
			}
			return result;
		});
	}

	#show(choice: SubtitleChoice, read: (signal: AbortSignal) => Promise<SubtitleFileResult>): void {
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;
		this.#choice = choice;
		this.#lastChoice = choice;
		this.#timeline = undefined;
		this.#showingSource = undefined;
		this.#status = { kind: 'loading' };
		void read(controller.signal).then((result) => {
			if (controller.signal.aborted) return;
			if (result.ok) {
				this.#timeline = new SubtitleTimeline(result.value);
				this.#status = { kind: 'showing' };
			} else {
				this.#status = { kind: 'failed', error: result.error };
			}
		});
	}

	#clear(): void {
		this.#controller?.abort();
		this.#controller = undefined;
		this.#choice = OFF;
		this.#timeline = undefined;
		this.#showingSource = undefined;
		this.#status = { kind: 'off' };
	}
}
