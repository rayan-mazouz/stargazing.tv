/**
 * "Continue watching" as a list of titles (see `library-titles`), with the episode each series
 * plays, which the list learns as it loads: its cards name it.
 * @module
 */

import { SvelteMap } from 'svelte/reactivity';
import type { TitleKey } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import type { EpisodeReference } from '#lib/player/next-episode.ts';
import { PagedList } from '#lib/title/paged-list.svelte.ts';
import type { ContinueWatchingPick } from './continue-watching.ts';
import { continueWatchingTitles, type LibraryCatalog } from './library-titles.ts';
import { titleKey } from './watch-progress.ts';

/** The titles of "continue watching", loaded page by page. */
export class ContinueWatchingList {
	readonly list: PagedList<TitleSummary>;
	readonly #episodes = new SvelteMap<string, EpisodeReference>();

	constructor(catalog: LibraryCatalog, picks: readonly ContinueWatchingPick[]) {
		this.list = new PagedList(continueWatchingTitles(catalog, picks, this.#episodes));
	}

	/** The episode the series `title` plays, once its page loaded. */
	episodeOf(title: TitleKey): EpisodeReference | undefined {
		return this.#episodes.get(titleKey(title));
	}
}
