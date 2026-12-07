/**
 * The subtitles of the video playing: which file shows (off, one of the list, or a file the user
 * opened), its cues once read, and the timing offset, all for the current video only. The
 * preferred language from the settings is picked automatically once per video, unless the user
 * chose first; a file that can't be read leaves the subtitles off with its error, never touches
 * playback.
 * @module
 */

import { seconds, type Seconds } from '#lib/seconds.ts';
import type { SubtitleSource } from '#lib/streams/subtitle-sources.ts';
import type { SubtitleCue } from './subtitle-cues.ts';
import {
	fetchSubtitleFile,
	readLocalSubtitleFile,
	type SubtitleFileError,
	type SubtitleFileResult
} from './subtitle-file.ts';
import { shiftSubtitleOffset, SubtitleTimeline } from './subtitle-timing.ts';

/** What shows: nothing, a file of the list, or a file opened from the device (by its name). */
export type SubtitleChoice =
	| { readonly kind: 'off' }
	| { readonly kind: 'source'; readonly source: SubtitleSource }
	| { readonly kind: 'file'; readonly name: string };

/** Where the chosen file stands. */
export type SubtitleStatus =
	| { readonly kind: 'off' }
	| { readonly kind: 'loading' }
	| { readonly kind: 'showing' }
	| { readonly kind: 'failed'; readonly error: SubtitleFileError };

const OFF: SubtitleChoice = { kind: 'off' };

/** The first file of `language` in `sources` (the provider's captions come first). */
export function preferredSource(
	sources: readonly SubtitleSource[],
	language: string | undefined
): SubtitleSource | undefined {
	if (language === undefined) return undefined;
	return sources.find((source) => source.language === language);
}

/** The current video's subtitles. */
export class SubtitleTrack {
	#choice = $state.raw<SubtitleChoice>(OFF);
	#status = $state.raw<SubtitleStatus>({ kind: 'off' });
	#timeline = $state.raw<SubtitleTimeline | undefined>();
	#offset = $state(seconds(0));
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
	/** The timing offset: positive shows the cues later. */
	get offset(): Seconds {
		return this.#offset;
	}

	/** The cues showing at `position` of the video. */
	cuesAt(position: Seconds): readonly SubtitleCue[] {
		return this.#timeline?.cuesAt(position, this.#offset) ?? [];
	}

	/** Shows `source`, chosen by the user. */
	select(source: SubtitleSource): void {
		this.#chosenByUser = true;
		this.#show({ kind: 'source', source }, (signal) => fetchSubtitleFile(source, signal));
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
		if (last.kind === 'source') {
			this.select(last.source);
			return;
		}
		const source = preferredSource(sources, language) ?? sources[0];
		if (source !== undefined) this.select(source);
	}

	/** Picks the preferred language among `sources`, unless the user chose or one shows. */
	autoPick(sources: readonly SubtitleSource[], language: string | undefined): void {
		if (this.#chosenByUser || this.#choice.kind !== 'off') return;
		const source = preferredSource(sources, language);
		if (source !== undefined) {
			this.#show({ kind: 'source', source }, (signal) => fetchSubtitleFile(source, signal));
		}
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

	#show(choice: SubtitleChoice, read: (signal: AbortSignal) => Promise<SubtitleFileResult>): void {
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;
		this.#choice = choice;
		this.#lastChoice = choice;
		this.#timeline = undefined;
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
		this.#status = { kind: 'off' };
	}
}
