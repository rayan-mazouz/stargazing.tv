/**
 * The downloads, as the interface sees them (AGENTS.md, Downloads): the list kept on the device,
 * the queue that runs at most two at once in the downloads worker, and the shell that writes
 * each file. Adding a download asks the shell where to save it first (the desktop's save
 * dialog); each running one saves where it stands after every piece, so a download paused, or
 * cut by closing the app, resumes from there. Cancelling or removing an unfinished download
 * deletes its partial file; removing a finished one leaves the file. A finished download whose file
 * the user deleted outside the app leaves the list when it is checked (the Downloads page opening,
 * the app coming back to the front). Storage failures never stop downloads: the list then lasts
 * until the app closes.
 * @module
 */

import type { DownloadSubtitles } from '@stargazing/bridge/downloads';
import { createContext } from 'svelte';
import type { TitleKind, TmdbId } from '#lib/catalog/ids.ts';
import type { EpisodePlace } from '#lib/catalog/episode-place.ts';
import type { ImagePath } from '#lib/catalog/images.ts';
import { systemClock, type Clock } from '#lib/clock.ts';
import type { StorageError } from '#lib/library/library-database.ts';
import { readStoredRecord, storedRecord } from '#lib/library/stored-record.ts';
import { now } from '#lib/library/timestamp.ts';
import type { DownloadFiles } from '#lib/platform/download-files.ts';
import { failure, success, type Result } from '#lib/result.ts';
import type { Seconds } from '#lib/seconds.ts';
import type { StreamMedia, TitleNames } from '#lib/streams/stream-media.ts';
import type { SubtitleLanguages } from '#lib/player/subtitles/subtitle-style.ts';
import { sameMedia } from '#lib/player/watch-item.ts';
import type { AudioLanguage, StreamAudio } from '#lib/streams/stream-audio.ts';
import type { DownloadJob } from './download-engine.ts';
import {
	downloadFailureOf,
	type DownloadError,
	type DownloadFailure,
	type DownloadFileError
} from './download-error.ts';
import type { ChunkEncoding, FileOperation } from './download-messages.ts';
import type { ResumePoint } from './download-order.ts';
import {
	canPause,
	canResume,
	downloadsToStart,
	MAXIMUM_DOWNLOADS,
	type DownloadStatus
} from './download-queue.ts';
import { downloadBaseName } from './file-names.ts';
import { DOWNLOAD_FORMAT, type StoredDownload } from './stored-download.ts';

/** A download in the list. */
export interface Download extends Omit<StoredDownload, 'status'> {
	readonly status: DownloadStatus;
}

/** A movie or episode a page offers to download. */
export interface DownloadItem {
	readonly media: StreamMedia;
	/** The movie or series it belongs to. */
	readonly title: { readonly kind: TitleKind; readonly id: TmdbId; readonly name: string };
	readonly year: number | undefined;
	readonly episodeName: string | undefined;
	readonly posterPath: ImagePath | undefined;
	/** Its runtime on TMDB, which tells a placeholder from short content. */
	readonly runtime: Seconds | undefined;
	/** For an episode, its place among the series' numbered seasons (see `StreamHints`). */
	readonly episodePlace: EpisodePlace | undefined;
	/** Its title's names, year and countries (see `StreamHints`). */
	readonly titleNames: TitleNames | undefined;
}

/** Why a download couldn't be added: the list is full, or the shell couldn't save there. */
export type AddError = 'listFull' | DownloadFailure;

/** Something to announce about a download: it finished, or failed. */
export interface DownloadEvent {
	readonly kind: 'finished' | 'failed';
	readonly download: Download;
}

/** Where the list is kept: the downloads database, or a fake one in tests. */
export interface DownloadStore {
	readAll(): Promise<Result<ReadonlyMap<string, unknown>, StorageError>>;
	write(key: string, record: unknown): Promise<Result<undefined, StorageError>>;
	delete(keys: readonly string[]): Promise<Result<undefined, StorageError>>;
}

/** What runs downloads: the downloads worker, or a fake one in tests. */
export interface DownloadRunner {
	run(
		id: string,
		job: DownloadJob,
		encoding: ChunkEncoding,
		handlers: {
			readonly file: (operation: FileOperation) => Promise<Result<undefined, DownloadFileError>>;
			readonly progress: (point: ResumePoint, fraction: number) => void;
		}
	): Promise<Result<undefined, DownloadError>>;
	stop(id: string): void;
}

/** What the state class works with. */
export interface DownloadsServices {
	/** The shell's writer, or `undefined` outside the shells: nothing can be downloaded. */
	readonly files: DownloadFiles | undefined;
	/** The list's storage, as opening it went. */
	readonly store: Result<DownloadStore, StorageError>;
	readonly runner: DownloadRunner;
	readonly clock?: Clock;
}

/** Whether the list is saved on the device. */
export type DownloadsStorage = 'saving' | 'unavailable' | 'failing';

/**
 * Whether the file of the finished `download` is gone: `false` too when that can't be told (no
 * file or name kept, or the shell unable to look), so such a download stays.
 */
async function isGone(download: Download, files: DownloadFiles): Promise<boolean> {
	if (download.file === undefined || download.savedName === undefined) return false;
	const exists = await files.exists({
		target: download.target,
		file: download.file,
		name: download.savedName
	});
	return exists.ok && !exists.value;
}

/** The download stored as `download` (a running one is stored waiting, to resume next time). */
function stored(download: Download): unknown {
	const status = download.status === 'running' ? 'queued' : download.status;
	return storedRecord(DOWNLOAD_FORMAT, { ...download, status });
}

/** The downloads, and what changes them. */
export class DownloadsState {
	#downloads = $state.raw<readonly Download[]>([]);
	/** The last download that finished or failed, for the live region. */
	#event = $state.raw<DownloadEvent | undefined>();
	#storage = $state<DownloadsStorage>('saving');
	/** How many stored downloads couldn't be read (another version's, or damaged). */
	#unreadable = $state<readonly string[]>([]);

	readonly #files: DownloadFiles | undefined;
	readonly #store: DownloadStore | undefined;
	readonly #runner: DownloadRunner;
	readonly #clock: Clock;
	/** The subtitles each running download saved, written beside its file when it finishes. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping the interface never reads
	readonly #subtitles = new Map<string, DownloadSubtitles>();
	/** The running downloads being cancelled: their file goes once their run ends. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping the interface never reads
	readonly #cancelling = new Set<string>();
	/**
	 * The downloads whose run hasn't ended yet: a paused one stops after its current step, and
	 * can't run again before.
	 */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping the interface never reads
	readonly #active = new Set<string>();
	/** Writes to the store, one after another, so the last change of a record is the one kept. */
	#writes: Promise<unknown> = Promise.resolve();
	/** The check of the finished downloads under way, which a check asked meanwhile shares. */
	#checking: Promise<void> | undefined;

	private constructor(services: DownloadsServices) {
		this.#files = services.files;
		this.#store = services.store.ok ? services.store.value : undefined;
		this.#runner = services.runner;
		this.#clock = services.clock ?? systemClock;
		if (!services.store.ok) this.#storage = 'unavailable';
	}

	/** The downloads kept on the device, the interrupted ones starting again. */
	static async open(services: DownloadsServices): Promise<DownloadsState> {
		const state = new DownloadsState(services);
		await state.#read();
		state.#schedule();
		return state;
	}

	/** Every download, in the order they were added. */
	get downloads(): readonly Download[] {
		return this.#downloads;
	}

	/** Whether this app can download: it runs in a shell that writes files. */
	get available(): boolean {
		return this.#files !== undefined;
	}

	get storage(): DownloadsStorage {
		return this.#storage;
	}

	/** How many stored downloads couldn't be read. */
	get unreadable(): number {
		return this.#unreadable.length;
	}

	get lastEvent(): DownloadEvent | undefined {
		return this.#event;
	}

	/** The download of `media`, if the list has one. */
	downloadOf(media: StreamMedia): Download | undefined {
		return this.#downloads.find((download) => sameMedia(download.media, media));
	}

	/**
	 * Adds a download of `item`, saving the subtitles of the preferred language beside it (of
	 * `subtitles`, see `DownloadJob.subtitles`), Vega's
	 * version in `audio` first, otherwise a stream in `audioLanguage` first, after asking the shell where (`undefined` when the user cancelled
	 * the save dialog).
	 */
	async add(
		item: DownloadItem,
		subtitles: SubtitleLanguages,
		audio: StreamAudio,
		audioLanguage: AudioLanguage
	): Promise<Result<Download | undefined, AddError>> {
		const files = this.#files;
		if (files === undefined) return failure('failed');
		const existing = this.downloadOf(item.media);
		if (existing !== undefined) return success(existing);
		if (this.#downloads.length >= MAXIMUM_DOWNLOADS) return failure('listFull');
		const baseName = downloadBaseName(
			item.media.kind === 'movie'
				? { kind: 'movie', title: item.title.name, year: item.year }
				: {
						kind: 'episode',
						series: item.title.name,
						season: item.media.season,
						episode: item.media.episode,
						episodeName: item.episodeName
					}
		);
		const target = await files.choose(baseName);
		if (!target.ok)
			return failure(downloadFailureOf({ kind: 'file', error: target.error }) ?? 'failed');
		if (target.value === undefined) return success(undefined);
		// The list may have changed while the dialog was open.
		const added = this.downloadOf(item.media);
		if (added !== undefined) return success(added);
		const download: Download = {
			id: crypto.randomUUID(),
			media: item.media,
			title: item.title,
			...(item.episodeName === undefined ? {} : { episodeName: item.episodeName }),
			...(item.posterPath === undefined ? {} : { posterPath: item.posterPath }),
			...(item.runtime === undefined ? {} : { runtime: item.runtime }),
			...(item.episodePlace === undefined ? {} : { episodePlace: item.episodePlace }),
			...(item.titleNames === undefined ? {} : { titleNames: item.titleNames }),
			...(subtitles.subtitleLanguage === undefined
				? {}
				: { subtitleLanguage: subtitles.subtitleLanguage }),
			...(subtitles.animeSubtitleLanguage === undefined
				? {}
				: { animeSubtitleLanguage: subtitles.animeSubtitleLanguage }),
			audio,
			audioLanguage,
			target: target.value,
			status: 'queued',
			fraction: 0,
			addedAt: now(this.#clock)
		};
		this.#downloads = [...this.#downloads, download];
		this.#save(download);
		this.#schedule();
		return success(download);
	}

	/** Pauses download `id`: a running one stops after its current piece. */
	pause(id: string): void {
		const download = this.#find(id);
		if (download === undefined || !canPause(download.status)) return;
		if (download.status === 'running') this.#runner.stop(id);
		this.#update(id, { status: 'paused' });
		this.#schedule();
	}

	/** Puts a paused or failed download `id` back in the queue, to resume where it stopped. */
	resume(id: string): void {
		const download = this.#find(id);
		if (download === undefined || !canResume(download.status)) return;
		this.#update(id, { status: 'queued', failure: undefined });
		this.#schedule();
	}

	/**
	 * Removes download `id` from the list. An unfinished one is cancelled: its partial file is
	 * deleted (once its run stops, when it runs). A finished one's file stays.
	 */
	remove(id: string): void {
		const download = this.#find(id);
		if (download === undefined) return;
		if (this.#active.has(id)) {
			this.#cancelling.add(id);
			this.#runner.stop(id);
			return;
		}
		this.#forget(download);
	}

	/**
	 * Removes the finished downloads whose file is gone, deleted outside the app, from the list
	 * and from storage; their subtitles, if any, are left as they are. Only finished downloads are
	 * checked, and one whose file can't be checked stays.
	 */
	checkFinished(): Promise<void> {
		this.#checking ??= this.#removeGone().finally(() => {
			this.#checking = undefined;
		});
		return this.#checking;
	}

	async #removeGone(): Promise<void> {
		const files = this.#files;
		if (files === undefined) return;
		const finished = this.#downloads.filter((download) => download.status === 'finished');
		const gone = await Promise.all(
			finished.map(async (download) => ((await isGone(download, files)) ? download : undefined))
		);
		for (const download of gone) {
			// Unless it was removed by hand while the shell looked.
			const current = download === undefined ? undefined : this.#find(download.id);
			if (current !== undefined) this.#forget(current);
		}
	}

	/** Deletes the stored downloads that couldn't be read. */
	clearUnreadable(): void {
		const keys = this.#unreadable;
		this.#unreadable = [];
		this.#write((store) => store.delete(keys));
	}

	async #read(): Promise<void> {
		const store = this.#store;
		if (store === undefined) return;
		const records = await store.readAll();
		if (!records.ok) {
			this.#storage = records.error.kind === 'unavailable' ? 'unavailable' : 'failing';
			return;
		}
		const downloads: Download[] = [];
		const unreadable: string[] = [];
		for (const [key, record] of records.value) {
			const download = readStoredRecord(DOWNLOAD_FORMAT, record);
			if (download.ok && download.value.id === key) downloads.push(download.value);
			else unreadable.push(key);
		}
		this.#downloads = downloads
			.toSorted((first, second) => first.addedAt.localeCompare(second.addedAt))
			.slice(-MAXIMUM_DOWNLOADS);
		this.#unreadable = unreadable;
	}

	/** Starts the downloads whose turn it is. */
	#schedule(): void {
		const files = this.#files;
		if (files === undefined) return;
		for (const download of downloadsToStart(this.#downloads)) {
			if (!this.#active.has(download.id)) this.#start(download, files);
		}
	}

	#start(download: Download, files: DownloadFiles): void {
		const { id } = download;
		this.#active.add(id);
		this.#update(id, { status: 'running' });
		const job: DownloadJob = {
			media: download.media,
			hints: {
				runtime: download.runtime,
				episodePlace: download.episodePlace,
				title: download.titleNames
			},
			subtitles: {
				subtitleLanguage: download.subtitleLanguage,
				animeSubtitleLanguage: download.animeSubtitleLanguage
			},
			audio: download.audio,
			audioLanguage: download.audioLanguage,
			resume: download.resume
		};
		void this.#runner
			.run(id, job, files.encoding, {
				file: (operation) => this.#fileOperation(id, operation, files),
				progress: (point, fraction) => {
					this.#update(id, { resume: point, fraction });
				}
			})
			.then((result) => {
				this.#active.delete(id);
				return this.#ended(id, result, files);
			});
	}

	/** Carries out a file operation of download `id`'s run. */
	async #fileOperation(
		id: string,
		operation: FileOperation,
		files: DownloadFiles
	): Promise<Result<undefined, DownloadFileError>> {
		const download = this.#find(id);
		if (download === undefined) return failure({ kind: 'failed' });
		switch (operation.kind) {
			case 'open': {
				const opened = await files.open(download.target, operation.extension, download.file);
				if (!opened.ok) return opened;
				this.#update(id, { file: opened.value });
				return success(undefined);
			}
			case 'write':
				if (download.file === undefined) return failure({ kind: 'failed' });
				return files.write(download.file, operation.offset, operation.chunk);
			case 'subtitles':
				this.#subtitles.set(id, { language: operation.language, text: operation.text });
				return success(undefined);
			default: {
				const unhandled: never = operation;
				throw new Error(`Unhandled file operation: ${String(unhandled)}`);
			}
		}
	}

	/** What follows the end of download `id`'s run. */
	async #ended(
		id: string,
		result: Result<undefined, DownloadError>,
		files: DownloadFiles
	): Promise<void> {
		const subtitles = this.#subtitles.get(id);
		this.#subtitles.delete(id);
		const download = this.#find(id);
		if (this.#cancelling.delete(id) || download === undefined) {
			if (download !== undefined) this.#forget(download);
			this.#schedule();
			return;
		}
		if (result.ok) {
			const finished =
				download.file === undefined
					? failure<DownloadFileError>({ kind: 'failed' })
					: await files.finish(download.file, subtitles);
			if (finished.ok) {
				this.#update(id, {
					status: 'finished',
					fraction: 1,
					resume: undefined,
					savedName: finished.value
				});
			} else {
				this.#fail(id, downloadFailureOf({ kind: 'file', error: finished.error }) ?? 'failed');
			}
		} else {
			const reason = downloadFailureOf(result.error);
			// Stopped: paused by the user, who set its status already.
			if (reason !== undefined) this.#fail(id, reason);
			else if (this.#find(id)?.status === 'running') this.#update(id, { status: 'queued' });
		}
		const ended = this.#find(id);
		if (ended?.status === 'finished') this.#event = { kind: 'finished', download: ended };
		if (ended?.status === 'failed') this.#event = { kind: 'failed', download: ended };
		this.#schedule();
	}

	#fail(id: string, reason: DownloadFailure): void {
		this.#update(id, { status: 'failed', failure: reason });
	}

	/**
	 * Removes `download` from the list, so the shell keeps nothing of it: an unfinished one's
	 * partial file is deleted, or its target forgotten when it never opened one; a finished one's
	 * target is forgotten, and its file stays.
	 */
	#forget(download: Download): void {
		this.#downloads = this.#downloads.filter((each) => each.id !== download.id);
		this.#write((store) => store.delete([download.id]));
		if (download.status === 'finished' || download.file === undefined) {
			void this.#files?.forget(download.target);
		} else {
			void this.#files?.discard(download.file);
		}
	}

	#find(id: string): Download | undefined {
		return this.#downloads.find((download) => download.id === id);
	}

	/** Changes download `id`, and saves it. */
	#update(id: string, change: Partial<Download>): void {
		const download = this.#find(id);
		if (download === undefined) return;
		const updated: Download = { ...download, ...change };
		this.#downloads = this.#downloads.map((each) => (each.id === id ? updated : each));
		this.#save(updated);
	}

	#save(download: Download): void {
		this.#write((store) => store.write(download.id, stored(download)));
	}

	/** Runs `write` on the store after the writes before it, and keeps the storage status. */
	#write(write: (store: DownloadStore) => Promise<Result<undefined, StorageError>>): void {
		const store = this.#store;
		if (store === undefined) return;
		this.#writes = this.#writes.then(async () => {
			const written = await write(store);
			this.#storage = written.ok ? 'saving' : 'failing';
		});
	}
}

export const [getDownloads, setDownloads] = createContext<DownloadsState>();
