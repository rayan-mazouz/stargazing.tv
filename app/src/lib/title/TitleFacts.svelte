<!--
@component
The facts line of a title: year, runtime (or number of seasons), content rating and TMDB rating,
separated by dots. Used on the title page and in the preview.
-->
<script lang="ts">
	import StarIcon from '~icons/mingcute/star-fill';
	import type { TitleDetails } from '#lib/catalog/title-details.ts';
	import type { TitleSummary } from '#lib/catalog/title-summary.ts';
	import { formatCount, formatRating, formatRuntime, formatYear } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';

	let {
		title,
		details,
		class: className = ''
	}: {
		title: TitleSummary | TitleDetails;
		/** The title's details, when loaded: runtime, seasons, content rating. */
		details?: TitleDetails | undefined;
		class?: string;
	} = $props();

	const date = $derived.by(() => {
		if (details !== undefined) {
			return details.kind === 'movie' ? details.releaseDate : details.firstAirDate;
		}
		return 'releaseDate' in title ? title.releaseDate : undefined;
	});

	const length = $derived.by(() => {
		if (details === undefined) return undefined;
		if (details.kind === 'movie') {
			return details.runtimeMinutes === undefined
				? undefined
				: formatRuntime(details.runtimeMinutes);
		}
		return details.seasons.length === 0
			? undefined
			: m.season_count({ count: details.seasons.length });
	});

	const rating = $derived(details?.rating ?? title.rating);
</script>

<p class={['flex flex-wrap items-center gap-x-2 gap-y-1', className]}>
	{#if date !== undefined}
		<span>{formatYear(date)}</span>
	{/if}
	{#if length !== undefined}
		<span aria-hidden="true">·</span>
		<span>{length}</span>
	{/if}
	{#if details?.contentRating !== undefined}
		<span aria-hidden="true">·</span>
		<span class="rounded-sm border border-current px-1 text-sm leading-tight">
			<span class="sr-only">{m.content_rating_label()}</span>
			{details.contentRating}
		</span>
	{/if}
	{#if rating !== undefined}
		<span aria-hidden="true">·</span>
		<span class="flex items-center gap-1">
			<StarIcon class="size-3.5 text-warning" aria-hidden="true" />
			<span class="sr-only">{m.rating_label()}</span>
			{formatRating(rating.average)}
			<span class="opacity-75">({m.vote_count({ count: formatCount(rating.voteCount) })})</span>
		</span>
	{/if}
</p>
