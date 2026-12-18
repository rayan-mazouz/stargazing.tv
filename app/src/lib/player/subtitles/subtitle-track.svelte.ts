/**
 * The subtitles of the video playing: which file shows (off, one of the list, or a file the user
 * opened), its cues once read, and the timing offset, all for the current video only. The
 * language the settings prefer (an anime's own), or the audio language's over audio in another,
 * is picked automatically, and follows the stream that plays, unless the user chose first. A language's files are read whole, the same-cues ones merged into one and the
 * rest in rank order, the first showing; when a file can't be read, the
 * language's other files are tried, and when none can, the subtitles stay off with the error,
 * never touching playback.
 * @module
 */

import { failure, success } from '#lib/result.ts';
import { seconds, type Seconds } from '#lib/seconds.ts';
import {
	groupByLanguage,
	MAXIMUM_SUBTITLE_READS,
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
import { mergeSubtitleFiles, type ReadSubtitleFile } from './subtitle-merge.ts';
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
	/**
	 * The chosen language's files, merged, in rank order: the panel's file
	 * list reads it, so duplicates are gone and the best ranked file stands first.
	 */
	#offering = $state.raw<{ language: string; sources: readonly SubtitleSource[] } | undefined>();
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
	/** The chosen language's files, merged, in rank order: the panel's file list. */
	get offering(): { language: string; sources: readonly SubtitleSource[] } | undefined {
		return this.#offering;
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
	 * follow, merged and in rank order, when the picked one can't be read.
	 */
	selectFile(source: SubtitleSource, sources: readonly SubtitleSource[]): void {
		this.#chosenByUser = true;
		const others = sources.filter((candidate) => candidate.id !== source.id);
		this.#show(
			{ kind: 'language', language: source.language, sources: [source, ...others] },
			false,
			async (signal) => {
				const picked = await fetchSubtitleFile(source, signal);
				if (picked.ok) {
					this.#showingSource = source;
					return picked;
				}
				if (signal.aborted) return picked;
				const merged = await this.#mergedFiles(others, signal);
				this.#offering = {
					language: source.language,
					sources: [source, ...merged.map((file) => file.source)]
				};
				const best = merged[0];
				if (best === undefined) return picked;
				this.#showingSource = best.source;
				return success(best.cues);
			}
		);
	}

	/** Shows a file the user opened from the device. */
	loadFile(file: File): void {
		this.#chosenByUser = true;
		this.#show({ kind: 'file', name: file.name }, false, () => readLocalSubtitleFile(file));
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

	/**
	 * Shows `language`'s files among `sources`, picked automatically (the preferred language, an
	 * anime's own, or the audio language's over audio in another: see `automaticSubtitleLanguage`), unless the user
	 * chose for this video. What showed until then was picked automatically too: it gives way to
	 * `language`, and goes off when there is none (the stream playing now has audio in the audio
	 * language).
	 */
	autoPick(sources: readonly SubtitleSource[], language: string | undefined): void {
		if (this.#chosenByUser) return;
		const current = this.#choice;
		if (language === undefined) {
			if (current.kind !== 'off') this.#clear();
			return;
		}
		const preferred = preferredSources(sources, language);
		const [best] = preferred;
		if (best === undefined) return;
		if (current.kind !== 'language' || current.language !== language) {
			this.#showLanguage(best.language, preferred);
			return;
		}
		// The same language with other files (the provider's captions arriving after the service's
		// list, or another provider's): read again, the file showing staying until then.
		const ids = (list: readonly SubtitleSource[]): string => list.map(({ id }) => id).join('\n');
		if (ids(current.sources) !== ids(preferred)) this.#showLanguage(language, preferred, true);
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

	/**
	 * Shows the language's files merged, in rank order, the best first; `refresh` when that
	 * language shows already, with other files (see `#show`).
	 */
	#showLanguage(language: string, sources: readonly SubtitleSource[], refresh = false): void {
		this.#show({ kind: 'language', language, sources }, refresh, async (signal) => {
			const merged = await this.#mergedFiles(sources, signal);
			this.#offering = { language, sources: merged.map((file) => file.source) };
			const best = merged[0];
			if (best === undefined) return failure({ kind: 'invalid' });
			this.#showingSource = best.source;
			return success(best.cues);
		});
	}

	/** Reads the language's files, merges them: the same-cues ones one, in rank order. */
	async #mergedFiles(
		sources: readonly SubtitleSource[],
		signal: AbortSignal
	): Promise<readonly ReadSubtitleFile[]> {
		const reads = await Promise.all(
			sources.slice(0, MAXIMUM_SUBTITLE_READS).map(async (source) => ({
				source,
				result: await fetchSubtitleFile(source, signal)
			}))
		);
		const files: ReadSubtitleFile[] = [];
		for (const read of reads) {
			if (read.result.ok) files.push({ source: read.source, cues: read.result.value });
		}
		return mergeSubtitleFiles(files);
	}

	/**
	 * Shows `choice`, read by `read`. While it is read, nothing shows, unless `refresh`: then the
	 * file showing stays until the new read succeeds, and stays if it fails.
	 */
	#show(
		choice: SubtitleChoice,
		refresh: boolean,
		read: (signal: AbortSignal) => Promise<SubtitleFileResult>
	): void {
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;
		this.#choice = choice;
		this.#lastChoice = choice;
		if (!refresh) {
			this.#timeline = undefined;
			this.#showingSource = undefined;
			this.#offering = undefined;
			this.#status = { kind: 'loading' };
		}
		void read(controller.signal).then((result) => {
			if (controller.signal.aborted) return;
			if (result.ok) {
				this.#timeline = new SubtitleTimeline(result.value);
				this.#status = { kind: 'showing' };
			} else if (this.#timeline === undefined) {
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
		this.#offering = undefined;
		this.#status = { kind: 'off' };
	}
}
