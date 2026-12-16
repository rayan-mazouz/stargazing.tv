/**
 * The library's lists of titles, for the home page and the Library page: "continue watching", the
 * watchlist and the history of watched titles, each loaded through the catalog (see
 * `library-titles`). A list is made again only when the titles it holds change, not each time
 * progress is saved, so a list on screen keeps its cards while a video plays in
 * picture-in-picture.
 * @module
 */

import { untrack } from 'svelte';
import type { TitleKey } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import { m } from '#lib/i18n/messages/messages.js';
import { PagedList } from '#lib/title/paged-list.svelte.ts';
import type { ContinueWatchingPick } from './continue-watching.ts';
import { ContinueWatchingList } from './continue-watching-list.svelte.ts';
import type { LibraryState } from './library-state.svelte.ts';
import { libraryTitles, type LibraryCatalog } from './library-titles.ts';
import { progressKey, titleKey } from './watch-progress.ts';

/** What identifies a pick in its list: its entry, and how it goes on. */
function pickKey(pick: ContinueWatchingPick): string {
	return `${pick.kind}:${progressKey(pick.entry.media)}`;
}

/**
 * `make`'s value for a key: made again only when the key changes, and without tracking what
 * `make` reads, so a derived value made from it follows the key alone.
 */
export function remembered<Value>(make: (key: string) => Value): (key: string) => Value {
	let last: { readonly key: string; readonly value: Value } | undefined;
	return (key) => {
		if (last?.key !== key) last = { key, value: untrack(() => make(key)) };
		return last.value;
	};
}

function titlesKey(titles: readonly TitleKey[]): string {
	return titles.map(titleKey).join(' ');
}

/** The library's lists of titles, for one page. */
export class LibraryLists {
	/** "Continue watching". */
	readonly continueWatching: ContinueWatchingList;
	/** The watchlist, the last added first. */
	readonly watchlist: PagedList<TitleSummary>;
	/** The titles with something watched, the most recent first. */
	readonly history: PagedList<TitleSummary>;

	constructor(library: LibraryState, catalog: LibraryCatalog) {
		const continueWatching = remembered(
			() => new ContinueWatchingList(catalog, library.continueWatching)
		);
		const watchlist = remembered(() => new PagedList(libraryTitles(catalog, library.watchlist)));
		const history = remembered(() => new PagedList(libraryTitles(catalog, library.history)));
		this.continueWatching = $derived(
			continueWatching(library.continueWatching.map(pickKey).join(' '))
		);
		this.watchlist = $derived(watchlist(titlesKey(library.watchlist)));
		this.history = $derived(history(titlesKey(library.history)));
	}

	/** The line a "continue watching" card shows: the episode a series goes on with. */
	readonly continueWatchingNote = (title: TitleSummary): string | undefined => {
		const episode = this.continueWatching.episodeOf(title);
		return episode === undefined
			? undefined
			: m.library_episode({ season: String(episode.season), episode: String(episode.episode) });
	};
}

/** Whether a list shows nothing and never will: every title it loaded was hidden. */
export function isEmptyList(list: PagedList<TitleSummary>): boolean {
	return list.isEmpty && list.status.kind === 'complete';
}
