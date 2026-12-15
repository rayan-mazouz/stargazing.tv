<!--
@component
The app's frame around every page: a link that skips to the content, the header with a Back
button on a title's or a person's page and on the search page (back in history, to the page the user came from as they
left it, its search, filters and sort included; home when the app opened on that page), the
wordmark
(plain branding, neither a link nor focusable), the main navigation (home, the browse pages and
the Library page; a bar at the bottom on narrow screens) and the links to watch together and the Downloads and Settings pages, the storage notice, the
failing-backups banner and the update banner, and the page in `<main>`. The header is a
translucent surface over the page's artwork. It shows what its width has room for, measured in
rem, so the TV layout's larger rem counts: the navigation's links show their names only on a wide
header (each has a tooltip while it shows its icon alone), and the wordmark only where it fits. The frame keeps within the screen border (the page scrolls under the header out
of sight, the border above it included), and within the system bars' safe-area insets on a
platform that draws edge to edge: the header and the page never sit under the status or
navigation bar, and the bottom navigation's surface reaches the screen's bottom edge (its own
padding keeps its items above the navigation bar), but stays above the screen border. The skip link, which Tab reaches, stays out of spatial
navigation; entering the navigation with the arrows focuses the current page's link, and Left
stays on its first link. The frame also keeps the browser's `theme-color` in step with the colour
theme and the light or dark theme in effect (the page background, see `colour-palettes`). On the player's page (`immersive`), the player covers the window: the header,
the notice and the navigation are hidden.
-->
<script lang="ts">
	import {
		BottomNavigation,
		buttonVariants,
		IconButton,
		iconButtonVariants,
		SkipNav,
		theme,
		Tooltip
	} from 'horizon-design';
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { MediaQuery } from 'svelte/reactivity';
	import AllIcon from '~icons/mingcute/grid-line';
	import BackIcon from '~icons/mingcute/arrow-left-line';
	import AnimeIcon from '~icons/mingcute/planet-line';
	import DownloadsIcon from '~icons/mingcute/download-2-line';
	import HomeIcon from '~icons/mingcute/home-4-line';
	import LibraryIcon from '~icons/mingcute/bookmarks-line';
	import MoviesIcon from '~icons/mingcute/movie-line';
	import SeriesIcon from '~icons/mingcute/tv-2-line';
	import SettingsIcon from '~icons/mingcute/settings-3-line';
	import TogetherIcon from '~icons/mingcute/group-line';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { pageBackground } from '#lib/colour-themes/colour-palettes.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { NOT_NAVIGABLE } from '#lib/input/spatial-navigation.ts';
	import { DESTINATION_HREFS } from './destinations.ts';
	import UpdateBanner from '#lib/updates/UpdateBanner.svelte';
	import BackupFailingBanner from './BackupFailingBanner.svelte';
	import StorageNotice from './StorageNotice.svelte';
	import Wordmark from './Wordmark.svelte';

	let {
		immersive = false,
		children
	}: {
		immersive?: boolean;
		children: Snippet;
	} = $props();

	const settings = getSettings();
	const themeColor = $derived(pageBackground(settings.colourTheme, theme.resolved));

	const navigationId = $props.id();

	interface Destination {
		readonly id: string;
		readonly label: string;
		readonly href: ResolvedPathname;
		readonly icon: Snippet;
	}

	const destinations: readonly Destination[] = [
		{ id: 'home', label: m.navigation_home(), href: DESTINATION_HREFS.home, icon: homeIcon },
		{
			id: 'all',
			label: m.navigation_all(),
			href: DESTINATION_HREFS.all,
			icon: allIcon
		},
		{
			id: 'movies',
			label: m.navigation_movies(),
			href: DESTINATION_HREFS.movies,
			icon: moviesIcon
		},
		{
			id: 'series',
			label: m.navigation_series(),
			href: DESTINATION_HREFS.series,
			icon: seriesIcon
		},
		{
			id: 'anime',
			label: m.navigation_anime(),
			href: DESTINATION_HREFS.anime,
			icon: animeIcon
		},
		{
			id: 'library',
			label: m.navigation_library(),
			href: DESTINATION_HREFS.library,
			icon: libraryIcon
		}
	];

	/** The look of the current page's link. */
	const CURRENT_PAGE = 'aria-[current=page]:bg-active aria-[current=page]:text-fg';

	const settingsHref = resolve('/settings');
	const downloadsHref = resolve('/downloads');
	const togetherHref = resolve('/together');

	/**
	 * The pages a Back button leads away from: a title's (its seasons included), a person's, and
	 * the search page, which the first search opened.
	 */
	const DETAIL_ROUTES = ['/movie/', '/series/', '/person/'];

	const backShown = $derived(
		page.route.id === '/search' ||
			DETAIL_ROUTES.some((route) => page.route.id?.startsWith(route) === true)
	);

	function goBack(): void {
		// Back in history restores the page left: its URL (search, filters, sort), its loaded lists
		// and its scroll position. With nothing behind (the app opened on this page), home.
		if (navigation.canGoBack) {
			history.back();
			return;
		}
		void goto(resolve('/'));
	}

	function isCurrent(href: string): boolean {
		return page.url.pathname === href;
	}

	function linkId(destination: Destination): string {
		return `${navigationId}-${destination.id}`;
	}

	const current = $derived(destinations.find((destination) => isCurrent(destination.href)));

	/** Where the navigation is in the header rather than at the bottom: `md`, as its classes say. */
	const navigationInHeader = new MediaQuery('min-width: 48rem');

	/**
	 * The header widths, in rem without its padding, from which it has room for the navigation's
	 * names (and the wordmark), or for the wordmark beside the navigation's icons or alone.
	 */
	const LABELS_WIDTH = 64;
	const WORDMARK_WITH_NAVIGATION_WIDTH = 46;
	const WORDMARK_ALONE_WIDTH = 22;
	/** The room the Back button takes, in rem, when it shows. */
	const BACK_WIDTH = 3.5;

	let headerWidth = $state(0);
	/** The header's width left for the rest once the Back button has its place. */
	const roomLeft = $derived(headerWidth - (backShown ? BACK_WIDTH : 0));
	const labelsShown = $derived(navigationInHeader.current && roomLeft >= LABELS_WIDTH);
	const wordmarkShown = $derived(
		roomLeft >= (navigationInHeader.current ? WORDMARK_WITH_NAVIGATION_WIDTH : WORDMARK_ALONE_WIDTH)
	);

	/** Keeps {@link headerWidth} in step with the header's, in rem (the root font size's). */
	function measureHeader(header: HTMLElement): () => void {
		const observer = new ResizeObserver(([entry]) => {
			if (entry === undefined) return;
			const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
			headerWidth = entry.contentRect.width / rem;
		});
		observer.observe(header);
		return () => {
			observer.disconnect();
		};
	}
</script>

<svelte:head>
	<meta name="theme-color" content={themeColor} />
</svelte:head>

<div
	class={[
		'flex flex-col bg-background pt-[calc(env(safe-area-inset-top)+var(--screen-border-top))] pr-[calc(env(safe-area-inset-right)+var(--screen-border-right))] pl-[calc(env(safe-area-inset-left)+var(--screen-border-left))] text-fg',
		'min-h-dvh',
		immersive
			? 'pb-(--screen-border-bottom)'
			: 'pb-[calc(var(--spacing)*16+var(--screen-border-bottom)+env(safe-area-inset-bottom))] md:pb-[calc(var(--screen-border-bottom)+env(safe-area-inset-bottom))]'
	]}
>
	<SkipNav href="#content" class={NOT_NAVIGABLE}>{m.skip_to_content()}</SkipNav>
	<header
		hidden={immersive}
		data-always-in-view
		class="sticky top-[calc(env(safe-area-inset-top)+var(--screen-border-top))] z-30 flex h-16 items-center gap-2 border-b border-border glass px-4 before:absolute before:inset-x-0 before:bottom-full before:h-(--screen-border-top) before:bg-background sm:gap-4 sm:px-8"
		{@attach measureHeader}
	>
		{#if backShown}
			<IconButton label={m.action_back()} variant="ghost" size="lg" onclick={goBack}>
				<BackIcon />
			</IconButton>
		{/if}
		{#if wordmarkShown}
			<!-- Branding only: Home is in the navigation. Its text names the app once to assistive technology. -->
			<span class="shrink-0 cursor-default px-2 select-none">
				<Wordmark />
			</span>
		{/if}
		<nav
			aria-label={m.navigation_label()}
			class="hidden shrink-0 md:block"
			data-focus={current === undefined ? undefined : linkId(current)}
			data-block-exit="left"
		>
			<ul class="flex items-center gap-1">
				{#each destinations as destination (destination.href)}
					<li>
						{#if labelsShown}
							{@render navigationLink(destination, {})}
						{:else}
							<Tooltip content={destination.label} triggerId={linkId(destination)}>
								{#snippet trigger(props)}
									{@render navigationLink(destination, props)}
								{/snippet}
							</Tooltip>
						{/if}
					</li>
				{/each}
			</ul>
		</nav>
		<span class="ms-auto flex shrink-0 items-center gap-1">
			<Tooltip content={m.navigation_together()}>
				{#snippet trigger(props)}
					<a
						{...props}
						href={togetherHref}
						aria-label={m.navigation_together()}
						aria-current={page.url.pathname.startsWith(togetherHref) ? 'page' : undefined}
						class={iconButtonVariants({
							size: 'lg',
							className: CURRENT_PAGE
						})}
					>
						<TogetherIcon aria-hidden="true" />
					</a>
				{/snippet}
			</Tooltip>
			<Tooltip content={m.navigation_downloads()}>
				{#snippet trigger(props)}
					<a
						{...props}
						href={downloadsHref}
						aria-label={m.navigation_downloads()}
						aria-current={isCurrent(downloadsHref) ? 'page' : undefined}
						class={iconButtonVariants({
							size: 'lg',
							className: CURRENT_PAGE
						})}
					>
						<DownloadsIcon aria-hidden="true" />
					</a>
				{/snippet}
			</Tooltip>
			<Tooltip content={m.navigation_settings()}>
				{#snippet trigger(props)}
					<a
						{...props}
						href={settingsHref}
						aria-label={m.navigation_settings()}
						aria-current={isCurrent(settingsHref) ? 'page' : undefined}
						class={iconButtonVariants({
							size: 'lg',
							className: CURRENT_PAGE
						})}
					>
						<SettingsIcon aria-hidden="true" />
					</a>
				{/snippet}
			</Tooltip>
		</span>
	</header>
	{#if !immersive}
		<StorageNotice />
		<BackupFailingBanner />
		<UpdateBanner />
	{/if}
	<main id="content" tabindex="-1" class="flex-1 focus-visible:outline-none">
		{@render children()}
	</main>
	<BottomNavigation
		label={m.navigation_label()}
		class={immersive
			? 'hidden'
			: 'right-[calc(env(safe-area-inset-right)+var(--screen-border-right))] bottom-(--screen-border-bottom) left-[calc(env(safe-area-inset-left)+var(--screen-border-left))] md:hidden'}
		items={destinations.map((destination) => ({
			label: destination.label,
			href: destination.href,
			active: isCurrent(destination.href),
			icon: destination.icon
		}))}
	/>
</div>

{#snippet navigationLink(destination: Destination, props: HTMLAttributes<HTMLElement>)}
	<a
		{...props}
		id={linkId(destination)}
		href={destination.href}
		aria-current={isCurrent(destination.href) ? 'page' : undefined}
		class={labelsShown
			? buttonVariants({ variant: 'ghost', size: 'lg', className: CURRENT_PAGE })
			: iconButtonVariants({ size: 'lg', className: CURRENT_PAGE })}
	>
		{@render destination.icon()}
		<span class={[!labelsShown && 'sr-only']}>{destination.label}</span>
	</a>
{/snippet}

{#snippet homeIcon()}<HomeIcon aria-hidden="true" />{/snippet}
{#snippet allIcon()}<AllIcon aria-hidden="true" />{/snippet}
{#snippet moviesIcon()}<MoviesIcon aria-hidden="true" />{/snippet}
{#snippet seriesIcon()}<SeriesIcon aria-hidden="true" />{/snippet}
{#snippet animeIcon()}<AnimeIcon aria-hidden="true" />{/snippet}
{#snippet libraryIcon()}<LibraryIcon aria-hidden="true" />{/snippet}
