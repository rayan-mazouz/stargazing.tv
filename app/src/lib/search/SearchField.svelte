<!--
@component
The search field, above the browse pages (All, Movies, Series, Anime) and the search page, in the
root layout so it stays the same field from one to the other: what is typed shows the search
page's results after a short pause, among the page's own titles (movies, series, anime; from All,
movies, series and people), a scope the search page keeps, or at once on the keyboard's
search key (a TV's on-screen keyboard included) or the search button inside the field (a
magnifier alone on a narrow screen, with its tooltip: the field has no icon of its own, so one
magnifier shows), which also move the focus to the button:
out of the field, an on-screen keyboard closes, and a remote's Down reaches the results. Once
something is typed, a clear button before it empties the field (in place of the browser's own,
which no remote reaches). A hint under the field says what it searches among, which its
placeholder only says until something is typed. The first search from a browse page opens the
search page as a new history entry, at its top, so Back returns to that page; the next ones
replace it. The field keeps the focus and what the user typed meanwhile. It shows the query of
the search page's URL (going back or forward to it), and is empty on a browse page; leaving for
another page drops a search not sent yet. Focusing it starts loading the search's understanding
(see `search-understanding`), so the first search doesn't wait for it.
-->
<script lang="ts">
	import { Button, Field, IconButton, Input, Tooltip } from 'horizon-design';
	import { MediaQuery } from 'svelte/reactivity';
	import CloseIcon from '~icons/mingcute/close-line';
	import SearchIcon from '~icons/mingcute/search-line';
	import { afterNavigate, beforeNavigate, goto, type NavigationTarget } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { SearchScope } from '#lib/catalog/search.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { SearchUnderstanding } from './understanding/search-understanding.ts';
	import {
		MAXIMUM_QUERY_LENGTH,
		querySearch,
		readQuery,
		isSearchScope,
		readScope,
		SEARCH_DEBOUNCE_MS
	} from './search-query.ts';

	let {
		understanding,
		class: className = ''
	}: { understanding: Pick<SearchUnderstanding, 'index'>; class?: string } = $props();

	const SEARCH_ROUTE = '/search';

	const buttonId = $props.id();
	const fieldId = `${buttonId}-field`;

	/** Where the search button shows its icon alone (Tailwind's `max-sm`), and so its tooltip. */
	const iconOnly = new MediaQuery('width < 40rem');

	let text = $state('');
	/** The query of the search this field started, until its navigation ends. */
	let sent: string | undefined;
	let pending: ReturnType<typeof setTimeout> | undefined;

	const onSearchPage = $derived(page.route.id === SEARCH_ROUTE);

	/** What the field searches among: the browse page's titles, or the search page's scope. */
	const scope: SearchScope = $derived.by(() => {
		if (onSearchPage) return readScope(page.url.searchParams);
		const category = page.params.category;
		return isSearchScope(category) ? category : 'all';
	});

	const LABELS: Readonly<Record<SearchScope, () => string>> = {
		all: m.search_label,
		movies: m.search_label_movies,
		series: m.search_label_series,
		anime: m.search_label_anime
	};

	/** The hint under the field, which says what it searches among, even once something is typed. */
	const HINTS: Readonly<Record<SearchScope, () => string>> = {
		all: m.search_hint,
		movies: m.search_hint_movies,
		series: m.search_hint_series,
		anime: m.search_hint_anime
	};

	/** Whether `target` is the search this field started. */
	function isSent(target: NavigationTarget | null): boolean {
		return (
			sent !== undefined &&
			target?.route.id === SEARCH_ROUTE &&
			readQuery(target.url.searchParams) === sent
		);
	}

	function cancelPending(): void {
		clearTimeout(pending);
		pending = undefined;
	}

	beforeNavigate((navigation) => {
		if (isSent(navigation.to)) return;
		sent = undefined;
		cancelPending();
	});

	afterNavigate((navigation) => {
		// After its own search, the field keeps what the user has typed since.
		if (isSent(navigation.to)) {
			sent = undefined;
			return;
		}
		const target = navigation.to;
		text = target?.route.id === SEARCH_ROUTE ? readQuery(target.url.searchParams) : '';
	});

	/** Stops the pending search when the field goes away. */
	function stopPending(): () => void {
		return cancelPending;
	}

	function follow(): void {
		cancelPending();
		pending = setTimeout(() => {
			pending = undefined;
			void search();
		}, SEARCH_DEBOUNCE_MS);
	}

	/** Empties the field, as typing it away would, and leaves the focus in it to type again. */
	function clear(): void {
		text = '';
		document.getElementById(fieldId)?.focus();
		follow();
	}

	async function search(): Promise<void> {
		const query = querySearch(text, scope);
		// A blank query empties the search page; elsewhere it has nothing to search.
		if (text.trim() === '' && !onSearchPage) return;
		const opening = !onSearchPage;
		sent = readQuery(new URLSearchParams(query));
		await goto(query === '' ? resolve('/search') : resolve(`/search?${query}`), {
			replace: !opening,
			reset: false
		});
		if (opening) scrollTo({ top: 0, behavior: 'instant' });
	}
</script>

<form
	role="search"
	class={className}
	{@attach stopPending}
	onfocusin={() => {
		void understanding.index();
	}}
	onsubmit={(event) => {
		event.preventDefault();
		// Out of the field, an on-screen keyboard closes: the user is done typing.
		document.getElementById(buttonId)?.focus();
		// The search searches at once, unless the results shown are the field's already.
		if (pending === undefined && onSearchPage) return;
		cancelPending();
		void search();
	}}
>
	<Field helperText={HINTS[scope]()}>
		<!-- The browser's own clear button takes no focus, so a remote can't reach it: ours replaces it. -->
		<Input
			id={fieldId}
			class="w-full rounded-full ps-5 pe-0 [&_input::-webkit-search-cancel-button]:hidden"
			type="search"
			size="lg"
			bind:value={text}
			maxlength={MAXIMUM_QUERY_LENGTH}
			aria-label={LABELS[scope]()}
			placeholder={LABELS[scope]()}
			autocomplete="off"
			enterkeyhint="search"
			oninput={follow}
		>
			{#snippet end()}
				{#if text !== ''}
					<IconButton label={m.search_clear()} size="md" class="rounded-full" onclick={clear}>
						<CloseIcon />
					</IconButton>
				{/if}
				<Tooltip content={m.search_action()} triggerId={buttonId} disabled={!iconOnly.current}>
					{#snippet trigger(props)}
						<Button
							{...props}
							id={buttonId}
							type="submit"
							variant="tint"
							size="lg"
							pill
							class="-me-px shrink-0 max-sm:w-control-lg max-sm:px-0"
						>
							<!-- On a narrow screen, the field keeps the room: the button shows a magnifier alone. -->
							<SearchIcon aria-hidden="true" class="text-current! sm:hidden" />
							<span class="max-sm:sr-only">{m.search_action()}</span>
						</Button>
					{/snippet}
				</Tooltip>
			{/snippet}
		</Input>
	</Field>
</form>
