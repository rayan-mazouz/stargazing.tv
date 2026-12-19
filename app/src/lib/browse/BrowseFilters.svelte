<!--
@component
The filters and sort of a browse page: genre (the Anime page's own, see `anime-genres.ts`), year, minimum rating and sort, then, on the Anime
page, series, movies or both. Each filter is a `horizon-design` select, whose list every input (a remote and a
controller included) opens and moves through. A change goes into the page's URL, which loads the
new list and keeps it on going back.
-->
<script lang="ts">
	import { SegmentGroup, Select } from 'horizon-design';
	import { ANIME_GENRE_LIST, animeGenreShown, isAnimeGenre } from '#lib/catalog/anime-genres.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import type { Genre } from '#lib/catalog/genres.ts';
	import type { DiscoverSort } from '#lib/catalog/title-lists.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import {
		BROWSE_SORTS,
		FIRST_YEAR,
		MINIMUM_RATINGS,
		type BrowseCategory,
		type BrowseFilters
	} from './browse-query.ts';
	import { ANIME_GENRE_NAMES } from './anime-genre-names.ts';

	let {
		category,
		filters,
		genres,
		currentYear,
		onchange
	}: {
		category: BrowseCategory;
		filters: BrowseFilters;
		genres: readonly Genre[];
		/** The user's current year: the latest the year filter offers. */
		currentYear: number;
		onchange: (filters: BrowseFilters) => void;
	} = $props();

	/** The value of each filter's "any" option, which no genre id, year or rating can take. */
	const ANY = 'any';

	const SORT_LABELS: Readonly<Record<DiscoverSort, () => string>> = {
		popularity: m.browse_sort_popularity,
		rating: m.browse_sort_rating,
		releaseDate: m.browse_sort_release_date
	};

	const settings = getSettings();
	const anime = $derived(category === 'anime');

	// The Anime page's genres are its own (see `anime-genres.ts`), sorted by name.
	const genreItems = $derived([
		{ value: ANY, label: m.browse_any_genre() },
		...(anime
			? ANIME_GENRE_LIST.filter((genre) => animeGenreShown(genre, settings.contentFilters))
					.map((genre) => ({ value: genre, label: ANIME_GENRE_NAMES[genre]() }))
					.sort((first, second) => first.label.localeCompare(second.label, settings.language))
			: genres.map((genre) => ({ value: String(genre.id), label: genre.name })))
	]);

	const yearItems = $derived([
		{ value: ANY, label: m.browse_any_year() },
		...Array.from({ length: currentYear - FIRST_YEAR + 1 }, (_, index) => {
			const year = String(currentYear - index);
			return { value: year, label: year };
		})
	]);

	const ratingItems = $derived([
		{ value: ANY, label: m.browse_any_rating() },
		...MINIMUM_RATINGS.map((rating) => ({
			value: String(rating),
			label: m.browse_rating_at_least({ rating: String(rating) })
		}))
	]);

	const sortItems = $derived(
		BROWSE_SORTS.map((sort) => ({ value: sort, label: SORT_LABELS[sort]() }))
	);

	/** The value of an optional number filter's select. */
	function valueOf(number: number | undefined): string[] {
		return [number === undefined ? ANY : String(number)];
	}

	/** The number a select chose, or `undefined` for its "any" option. */
	function chosenNumber(value: readonly string[]): number | undefined {
		const chosen = value[0];
		return chosen === undefined || chosen === ANY ? undefined : Number(chosen);
	}
</script>

<div class="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
	<Select
		class="min-w-0 sm:w-48"
		size="lg"
		label={m.browse_genre()}
		items={genreItems}
		value={anime ? [filters.animeGenre ?? ANY] : valueOf(filters.genre)}
		onValueChange={(details) => {
			const chosen = details.value[0];
			if (anime) {
				onchange({
					...filters,
					animeGenre: chosen !== undefined && isAnimeGenre(chosen) ? chosen : undefined
				});
				return;
			}
			const genre = genres.find((entry) => String(entry.id) === chosen);
			onchange({ ...filters, genre: genre?.id });
		}}
	/>
	<Select
		class="min-w-0 sm:w-48"
		size="lg"
		label={m.browse_year()}
		items={yearItems}
		value={valueOf(filters.year)}
		onValueChange={(details) => {
			onchange({ ...filters, year: chosenNumber(details.value) });
		}}
	/>
	<Select
		class="min-w-0 sm:w-48"
		size="lg"
		label={m.browse_rating()}
		items={ratingItems}
		value={valueOf(filters.minimumRating)}
		onValueChange={(details) => {
			onchange({ ...filters, minimumRating: chosenNumber(details.value) });
		}}
	/>
	<Select
		class="min-w-0 sm:w-48"
		size="lg"
		label={m.browse_sort()}
		items={sortItems}
		value={[filters.sort]}
		onValueChange={(details) => {
			const sort = BROWSE_SORTS.find((entry) => entry === details.value[0]);
			if (sort !== undefined) onchange({ ...filters, sort });
		}}
	/>
	{#if category === 'anime'}
		<SegmentGroup
			class="col-span-2 justify-self-end sm:ms-auto"
			aria-label={m.browse_kind_label()}
			size="lg"
			value={filters.kind}
			items={[
				{ value: 'tv', label: m.navigation_series() },
				{ value: 'movie', label: m.navigation_movies() },
				{ value: 'all', label: m.browse_kind_both() }
			]}
			onValueChange={(details) => {
				if (details.value === 'tv' || details.value === 'movie' || details.value === 'all') {
					onchange({ kind: details.value, sort: filters.sort, animeGenre: filters.animeGenre });
				}
			}}
		/>
	{/if}
</div>
