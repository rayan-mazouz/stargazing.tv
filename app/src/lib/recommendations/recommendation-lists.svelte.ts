/**
 * The home page's recommendation lists, made on the device from the library (see
 * `docs/architecture/recommendations.md`): "Top picks for you", and "Because you watched" each of
 * the two titles viewed most recently. Each is one page, loaded as its row nears the screen, with
 * the code that loads and scores it (`recommendation-pages`), kept off the first screen. The
 * lists are made again only when the titles they are made from change (the sources, or the
 * library's titles they leave out), not each time progress is saved, so a row on screen keeps
 * its cards while a video plays in picture-in-picture.
 * @module
 */

import type { TitleKey } from '#lib/catalog/ids.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';
import { remembered } from '#lib/library/library-lists.svelte.ts';
import type { LibraryState } from '#lib/library/library-state.svelte.ts';
import { titleKey } from '#lib/library/watch-progress.ts';
import { PagedList } from '#lib/title/paged-list.svelte.ts';
import type { RecommendationCatalog, RecommendationPage } from './recommendation-pages.ts';
import {
	excludedTitles,
	recommendationSources,
	type RecommendationSource
} from './recommendation-sources.ts';

/** How many "Because you watched" lists the home page shows, from the most recent titles. */
export const BECAUSE_LISTS = 2;

/** A source's name, once its details have loaded. */
class SourceName {
	value: string | undefined = $state();
}

/** A recommendation list, with what it was made from. */
export class RecommendedList extends PagedList<TitleSummary> {
	/** What the list was made from: two lists made from the same basis are the same list. */
	readonly basis: string;
	/** The title a "Because you watched" list is made from. */
	readonly source: TitleKey | undefined;
	readonly #sourceName: SourceName | undefined;

	private constructor(
		basis: string,
		first: RecommendationPage | { readonly items: readonly TitleSummary[] },
		source?: { readonly title: TitleKey; readonly name: SourceName }
	) {
		super(first);
		this.basis = basis;
		this.source = source?.title;
		this.#sourceName = source?.name;
	}

	/** An empty list, complete at once: the library holds nothing to recommend from. */
	static empty(basis: string): RecommendedList {
		return new RecommendedList(basis, { items: [] });
	}

	/** "Top picks for you", from `sources`. */
	static topPicks(
		basis: string,
		catalog: RecommendationCatalog,
		sources: readonly RecommendationSource[],
		excluded: ReadonlySet<string>
	): RecommendedList {
		return new RecommendedList(basis, async (context) => {
			const { topPicksPage } = await import('./recommendation-pages.ts');
			return topPicksPage(catalog, sources, excluded)(context);
		});
	}

	/** "Because you watched" `source`. */
	static because(
		basis: string,
		catalog: RecommendationCatalog,
		source: TitleKey,
		excluded: ReadonlySet<string>
	): RecommendedList {
		const name = new SourceName();
		const load: RecommendationPage = async (context) => {
			const { becausePage } = await import('./recommendation-pages.ts');
			return becausePage(catalog, source, excluded, (loaded) => {
				name.value = loaded;
			})(context);
		};
		return new RecommendedList(basis, load, { title: source, name });
	}

	/** The source's name, once loaded; `undefined` for "Top picks for you". */
	get name(): string | undefined {
		return this.#sourceName?.value;
	}
}

/**
 * `restored` when it is a list made from the same basis and source as `current` (going back
 * shows it as the user left it), otherwise `current`.
 */
export function keptList(
	restored: PagedList<TitleSummary> | undefined,
	current: RecommendedList
): RecommendedList {
	if (!(restored instanceof RecommendedList) || restored.basis !== current.basis) return current;
	const sameSource =
		restored.source === undefined || current.source === undefined
			? restored.source === current.source
			: titleKey(restored.source) === titleKey(current.source);
	return sameSource ? restored : current;
}

/** A "Because you watched" list. */
export interface BecauseList {
	readonly source: TitleKey;
	readonly list: RecommendedList;
}

/** What one basis gives. */
interface Lists {
	readonly topPicks: RecommendedList;
	readonly because: readonly BecauseList[];
}

/** What lists made from `sources` and leaving out `excluded` hold: their basis. */
function basisOf(sources: readonly RecommendationSource[], excluded: ReadonlySet<string>): string {
	const sourceKeys = sources.map(
		(source) => `${source.viewed ? 'viewed' : 'listed'}:${titleKey(source.title)}`
	);
	return `${sourceKeys.join(' ')}|${[...excluded].toSorted().join(' ')}`;
}

/** The home page's recommendation lists, for one page. */
export class RecommendationLists {
	/** "Top picks for you": empty and complete for an empty library. */
	readonly topPicks: RecommendedList;
	/** "Because you watched", the most recent title first: at most {@link BECAUSE_LISTS}. */
	readonly because: readonly BecauseList[];

	constructor(library: LibraryState, catalog: RecommendationCatalog) {
		const sources = $derived(
			recommendationSources({
				progress: library.entries().progress,
				continueWatching: library.continueWatching,
				watchlist: library.watchlist
			})
		);
		const excluded = $derived(excludedTitles(library));
		const lists = remembered((basis): Lists => {
			if (sources.length === 0) return { topPicks: RecommendedList.empty(basis), because: [] };
			return {
				topPicks: RecommendedList.topPicks(basis, catalog, sources, excluded),
				because: sources
					.filter((source) => source.viewed)
					.slice(0, BECAUSE_LISTS)
					.map((source) => ({
						source: source.title,
						list: RecommendedList.because(basis, catalog, source.title, excluded)
					}))
			};
		});
		const current = $derived(lists(basisOf(sources, excluded)));
		this.topPicks = $derived(current.topPicks);
		this.because = $derived(current.because);
	}
}
