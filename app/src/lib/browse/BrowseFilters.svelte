<!--
@component
The filters and sort of a browse page: movies or series (on the Anime page), genre, year, minimum
rating, and sort. Each is the browser's own select, which every input (a remote included) can
use; each takes `tabindex="0"`, which spatial navigation needs to reach a select. A change goes
into the page's URL, which loads the new list and keeps it on going back.
-->
<script lang="ts">
	import { NativeSelect, SegmentGroup } from 'horizon-design';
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

	const SORT_LABELS: Readonly<Record<DiscoverSort, () => string>> = {
		popularity: m.browse_sort_popularity,
		rating: m.browse_sort_rating,
		releaseDate: m.browse_sort_release_date
	};

	const years = $derived(
		Array.from({ length: currentYear - FIRST_YEAR + 1 }, (_, index) => currentYear - index)
	);

	/** `text` as a number, or `undefined` for the "any" option's empty value. */
	function numberOf(text: string): number | undefined {
		return text === '' ? undefined : Number(text);
	}
</script>

<div class="flex flex-wrap items-end gap-3">
	{#if category === 'anime'}
		<SegmentGroup
			aria-label={m.browse_kind_label()}
			orientation="horizontal"
			size="lg"
			value={filters.kind}
			items={[
				{ value: 'tv', label: m.navigation_series() },
				{ value: 'movie', label: m.navigation_movies() }
			]}
			onValueChange={(details) => {
				if (details.value === 'tv' || details.value === 'movie') {
					onchange({ kind: details.value, sort: filters.sort });
				}
			}}
		/>
	{/if}
	<label class="flex flex-col gap-1 text-sm text-muted">
		{m.browse_genre()}
		<NativeSelect
			size="lg"
			tabindex={0}
			value={filters.genre === undefined ? '' : String(filters.genre)}
			onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
				const genre = genres.find((entry) => String(entry.id) === event.currentTarget.value);
				onchange({ ...filters, genre: genre?.id });
			}}
		>
			<option value="">{m.browse_any_genre()}</option>
			{#each genres as genre (genre.id)}
				<option value={String(genre.id)}>{genre.name}</option>
			{/each}
		</NativeSelect>
	</label>
	<label class="flex flex-col gap-1 text-sm text-muted">
		{m.browse_year()}
		<NativeSelect
			size="lg"
			tabindex={0}
			value={filters.year === undefined ? '' : String(filters.year)}
			onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
				onchange({ ...filters, year: numberOf(event.currentTarget.value) });
			}}
		>
			<option value="">{m.browse_any_year()}</option>
			{#each years as year (year)}
				<option value={String(year)}>{year}</option>
			{/each}
		</NativeSelect>
	</label>
	<label class="flex flex-col gap-1 text-sm text-muted">
		{m.browse_rating()}
		<NativeSelect
			size="lg"
			tabindex={0}
			value={filters.minimumRating === undefined ? '' : String(filters.minimumRating)}
			onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
				onchange({ ...filters, minimumRating: numberOf(event.currentTarget.value) });
			}}
		>
			<option value="">{m.browse_any_rating()}</option>
			{#each MINIMUM_RATINGS as rating (rating)}
				<option value={String(rating)}>
					{m.browse_rating_at_least({ rating: String(rating) })}
				</option>
			{/each}
		</NativeSelect>
	</label>
	<label class="flex flex-col gap-1 text-sm text-muted">
		{m.browse_sort()}
		<NativeSelect
			size="lg"
			tabindex={0}
			value={filters.sort}
			onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
				const sort = BROWSE_SORTS.find((entry) => entry === event.currentTarget.value);
				if (sort !== undefined) onchange({ ...filters, sort });
			}}
		>
			{#each BROWSE_SORTS as sort (sort)}
				<option value={sort}>{SORT_LABELS[sort]()}</option>
			{/each}
		</NativeSelect>
	</label>
</div>
