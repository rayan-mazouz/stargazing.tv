/**
 * The home page's recommendation lists, made on the device from the library (see
 * `docs/architecture/recommendations.md`): the top picks among movies and among series, and up to
 * {@link BECAUSE_LISTS} "Because you watched" lists, across the user's tastes. Each is one page,
 * loaded as its row nears the screen, with the code that loads and scores it
 * (`recommendation-pages`), kept off the first screen. The lists are made again only when the
 * titles they are made from change (the sources and their weights, or the library's titles they
 * leave out), not each time progress is saved, so a row on screen keeps its cards while a video
 * plays in picture-in-picture.
 * @module
 */

import type { TitleKind } from '#lib/catalog/ids.ts';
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

/**
 * The most "Because you watched" lists the home page shows: which sources they follow is known
 * only once the sources have loaded (see `becauseSources`), so each list is made by its place.
 */
export const BECAUSE_LISTS = 6;

/** A source's name, once its details have loaded. */
class SourceName {
	value: string | undefined = $state();
}

/** A recommendation list, with what it was made from. */
export class RecommendedList extends PagedList<TitleSummary> {
	/** What the list was made from: two lists made from the same basis are the same list. */
	readonly basis: string;
	readonly #sourceName: SourceName | undefined;

	private constructor(
		basis: string,
		first: RecommendationPage | { readonly items: readonly TitleSummary[] },
		sourceName?: SourceName
	) {
		super(first);
		this.basis = basis;
		this.#sourceName = sourceName;
	}

	/** An empty list, complete at once: the library holds nothing to recommend from. */
	static empty(basis: string): RecommendedList {
		return new RecommendedList(basis, { items: [] });
	}

	/** The top picks of `kind`, from `sources`. */
	static topPicks(
		basis: string,
		catalog: RecommendationCatalog,
		sources: readonly RecommendationSource[],
		excluded: ReadonlySet<string>,
		kind: TitleKind
	): RecommendedList {
		return new RecommendedList(basis, async (context) => {
			const { topPicksPage } = await import('./recommendation-pages.ts');
			return topPicksPage(catalog, sources, excluded, kind)(context);
		});
	}

	/** The "Because you watched" list at `index` among those `sources` give. */
	static because(
		basis: string,
		catalog: RecommendationCatalog,
		sources: readonly RecommendationSource[],
		index: number,
		excluded: ReadonlySet<string>
	): RecommendedList {
		const name = new SourceName();
		const load: RecommendationPage = async (context) => {
			const { becausePage } = await import('./recommendation-pages.ts');
			return becausePage(catalog, sources, index, excluded, (loaded) => {
				name.value = loaded;
			})(context);
		};
		return new RecommendedList(basis, load, name);
	}

	/** The name of a "Because you watched" list's source, once loaded. */
	get name(): string | undefined {
		return this.#sourceName?.value;
	}
}

/**
 * `restored` when it is a list made from the same basis as `current` (going back shows it as the
 * user left it), otherwise `current`. Both are the list of one place of the page.
 */
export function keptList(
	restored: PagedList<TitleSummary> | undefined,
	current: RecommendedList
): RecommendedList {
	return restored instanceof RecommendedList && restored.basis === current.basis
		? restored
		: current;
}

/** What one basis gives. */
interface Lists {
	readonly topMovies: RecommendedList;
	readonly topSeries: RecommendedList;
	readonly because: readonly RecommendedList[];
}

/** What lists made from `sources` and leaving out `excluded` hold: their basis. */
function basisOf(sources: readonly RecommendationSource[], excluded: ReadonlySet<string>): string {
	const sourceKeys = sources.map(
		(source) =>
			`${source.viewed ? 'viewed' : 'listed'}:${titleKey(source.title)}:${String(source.weight)}`
	);
	return `${sourceKeys.join(' ')}|${[...excluded].toSorted().join(' ')}`;
}

/** The home page's recommendation lists, for one page. */
export class RecommendationLists {
	/** The top picks among movies: empty and complete for an empty library. */
	readonly topMovies: RecommendedList;
	/** The top picks among series: empty and complete for an empty library. */
	readonly topSeries: RecommendedList;
	/**
	 * The "Because you watched" lists, in order: one for each viewed source, at most
	 * {@link BECAUSE_LISTS}; a list whose place has no source once loaded is empty.
	 */
	readonly because: readonly RecommendedList[];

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
			if (sources.length === 0) {
				return {
					topMovies: RecommendedList.empty(basis),
					topSeries: RecommendedList.empty(basis),
					because: []
				};
			}
			const viewed = sources.filter((source) => source.viewed).length;
			return {
				topMovies: RecommendedList.topPicks(basis, catalog, sources, excluded, 'movie'),
				topSeries: RecommendedList.topPicks(basis, catalog, sources, excluded, 'tv'),
				because: Array.from({ length: Math.min(viewed, BECAUSE_LISTS) }, (_, index) =>
					RecommendedList.because(basis, catalog, sources, index, excluded)
				)
			};
		});
		const current = $derived(lists(basisOf(sources, excluded)));
		this.topMovies = $derived(current.topMovies);
		this.topSeries = $derived(current.topSeries);
		this.because = $derived(current.because);
	}
}
