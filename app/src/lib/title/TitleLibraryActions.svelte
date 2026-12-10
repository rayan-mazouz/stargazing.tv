<!--
@component
A title page's library actions, first among its hero's actions (AGENTS.md, What the interface
shows): Play, or Resume for a started movie, or for a series the episode it goes on with (from
its place, even once removed from Continue watching, or the one after it when the user can't open
its place's); Add to or Remove from the watchlist; the
watched mark of a movie, or a menu marking every episode of a series; and Remove from Continue
watching while the title is there. Marking a series loads its
seasons first, and a live region says when it is done, or why it failed.
-->
<script lang="ts">
	import { Button, buttonVariants, Menu, MenuItem } from 'horizon-design';
	import AddIcon from '~icons/mingcute/add-line';
	import CheckIcon from '~icons/mingcute/check-line';
	import CloseIcon from '~icons/mingcute/close-line';
	import PlayIcon from '~icons/mingcute/play-fill';
	import type { TitleDetails } from '#lib/catalog/title-details.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import {
		episodeMayOpen,
		mayHaveEpisodeAfter,
		seriesEpisodes,
		type LibraryCatalog
	} from '#lib/library/library-titles.ts';
	import { isStarted } from '#lib/library/watch-progress.ts';
	import { movieWatchHref, seriesWatchHref } from '#lib/player/watch-links.ts';
	import { catalogErrorMessage } from '#lib/shell/catalog-error-message.ts';

	let { details, catalog }: { details: TitleDetails; catalog: LibraryCatalog } = $props();

	const library = getLibrary();

	const title = $derived({ kind: details.kind, id: details.id });
	const pick = $derived(library.pickFor(title));
	const inContinueWatching = $derived(library.isInContinueWatching(title));
	const inWatchlist = $derived(library.isInWatchlist(title));
	const movieWatched = $derived(
		details.kind === 'movie' && library.progressOf({ kind: 'movie', id: details.id })?.watched
	);

	const playLabel = $derived.by(() => {
		if (details.kind === 'movie') {
			const saved = library.savedPosition({ kind: 'movie', id: details.id });
			return saved === undefined ? m.action_play() : m.action_resume();
		}
		if (pick === undefined || pick.kind === 'movie') return m.action_play();
		// Its place's episode when it opens, otherwise the one after it, as Play leads.
		if (pick.kind === 'episode' && episodeMayOpen(details, pick.episode)) {
			if (!isStarted(pick.entry)) return m.action_continue();
			return m.action_resume_episode({
				season: String(pick.episode.season),
				episode: String(pick.episode.episode)
			});
		}
		const after = pick.kind === 'episode' ? pick.episode : pick.after;
		return mayHaveEpisodeAfter(details, after) ? m.action_continue() : m.action_play();
	});

	/** Why marking the series stopped, or that it is done: the live region's text. */
	let markStatus = $state<string | undefined>();
	let marking = $state(false);
	let markController: AbortController | undefined;

	async function markSeries(watched: boolean): Promise<void> {
		if (details.kind !== 'tv') return;
		markController?.abort();
		const controller = new AbortController();
		markController = controller;
		marking = true;
		markStatus = undefined;
		const episodes = await seriesEpisodes(catalog, details, { fetch, signal: controller.signal });
		if (controller.signal.aborted) return;
		marking = false;
		if (!episodes.ok) {
			markStatus = m.library_mark_failed({ reason: catalogErrorMessage(episodes.error) });
			return;
		}
		library.mark(episodes.value, watched);
		markStatus = watched ? m.library_marked_watched() : m.library_marked_unwatched();
	}

	/** Stops marking when the page goes away. */
	function stopMarking(): () => void {
		return () => {
			markController?.abort();
		};
	}
</script>

<a
	href={details.kind === 'movie' ? movieWatchHref(details.id) : seriesWatchHref(details.id)}
	class={buttonVariants({ variant: 'primary', size: 'lg' })}
>
	<PlayIcon aria-hidden="true" />
	{playLabel}
</a>
<Button
	variant="art"
	size="lg"
	onclick={() => {
		library.setInWatchlist(title, !inWatchlist);
	}}
>
	{#if inWatchlist}
		<CheckIcon aria-hidden="true" />
		{m.action_remove_from_watchlist()}
	{:else}
		<AddIcon aria-hidden="true" />
		{m.action_add_to_watchlist()}
	{/if}
</Button>
{#if details.kind === 'movie'}
	<Button
		variant="art"
		size="lg"
		onclick={() => {
			library.mark([{ kind: 'movie', id: details.id }], !movieWatched);
		}}
	>
		{movieWatched ? m.action_mark_unwatched() : m.action_mark_watched()}
	</Button>
{:else}
	<Menu
		triggerClass={buttonVariants({ variant: 'art', size: 'lg' })}
		onSelect={(event: { value: string }) => {
			void markSeries(event.value === 'watched');
		}}
	>
		{#snippet trigger()}
			<CheckIcon aria-hidden="true" />
			{m.action_mark_episodes()}
		{/snippet}
		<MenuItem value="watched" disabled={marking}>{m.action_mark_series_watched()}</MenuItem>
		<MenuItem value="unwatched" disabled={marking}>{m.action_mark_series_unwatched()}</MenuItem>
	</Menu>
{/if}
{#if inContinueWatching}
	<Button
		variant="art"
		size="lg"
		onclick={() => {
			library.removeFromContinueWatching(title);
		}}
	>
		<CloseIcon aria-hidden="true" />
		{m.action_remove_from_continue_watching()}
	</Button>
{/if}
<p role="status" class="basis-full text-md text-fg empty:hidden" {@attach stopMarking}>
	{markStatus}
</p>
