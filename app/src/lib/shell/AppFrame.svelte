<!--
@component
The app's frame around every page: a link that skips to the content, the header with the wordmark
(plain branding, neither a link nor focusable), the main navigation (home, the browse pages, search
and the Library page; a bar at the bottom on narrow screens) and the links to watch together and
the Downloads and Settings pages, the storage notice, the failing-backups banner and the update
banner, the page in
`<main>`, and a footer linking to the About page. The header is a translucent surface over the
page's artwork. The frame keeps within the screen border (the page scrolls under the header out
of sight, the border above it included). The skip link, which Tab reaches, stays out of spatial
navigation; entering the navigation with the arrows focuses the current page's link, and Left
stays on its first link. The frame also keeps the browser's `theme-color` in step with the theme
in effect, from horizon-design's
token values. While the player is in cinema mode (`immersive`), only the page shows: the header,
the notice, the footer and the navigation are hidden.
-->
<script lang="ts">
	import {
		BottomNavigation,
		buttonVariants,
		iconButtonVariants,
		SkipNav,
		theme,
		Tooltip
	} from 'horizon-design';
	import { tokenValues } from 'horizon-design/tokens';
	import type { Snippet } from 'svelte';
	import AnimeIcon from '~icons/mingcute/planet-line';
	import DownloadsIcon from '~icons/mingcute/download-2-line';
	import HomeIcon from '~icons/mingcute/home-4-line';
	import LibraryIcon from '~icons/mingcute/bookmarks-line';
	import MoviesIcon from '~icons/mingcute/movie-line';
	import SearchIcon from '~icons/mingcute/search-line';
	import SeriesIcon from '~icons/mingcute/tv-2-line';
	import SettingsIcon from '~icons/mingcute/settings-3-line';
	import TogetherIcon from '~icons/mingcute/group-line';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import { NOT_NAVIGABLE } from '#lib/input/spatial-navigation.ts';
	import UpdateBanner from '#lib/updates/UpdateBanner.svelte';
	import BackupFailingBanner from './BackupFailingBanner.svelte';
	import StorageNotice from './StorageNotice.svelte';
	import Wordmark from './Wordmark.svelte';

	let { immersive = false, children }: { immersive?: boolean; children: Snippet } = $props();

	const themeColor = $derived(tokenValues[theme.resolved].background.hex);

	const navigationId = $props.id();

	interface Destination {
		readonly id: string;
		readonly label: string;
		readonly href: ResolvedPathname;
		readonly icon: Snippet;
	}

	const destinations: readonly Destination[] = [
		{ id: 'home', label: m.navigation_home(), href: resolve('/'), icon: homeIcon },
		{
			id: 'movies',
			label: m.navigation_movies(),
			href: resolve('/[category=browse-category]', { category: 'movies' }),
			icon: moviesIcon
		},
		{
			id: 'series',
			label: m.navigation_series(),
			href: resolve('/[category=browse-category]', { category: 'series' }),
			icon: seriesIcon
		},
		{
			id: 'anime',
			label: m.navigation_anime(),
			href: resolve('/[category=browse-category]', { category: 'anime' }),
			icon: animeIcon
		},
		{ id: 'search', label: m.navigation_search(), href: resolve('/search'), icon: searchIcon },
		{
			id: 'library',
			label: m.navigation_library(),
			href: resolve('/library'),
			icon: libraryIcon
		}
	];

	const settingsHref = resolve('/settings');
	const downloadsHref = resolve('/downloads');
	const togetherHref = resolve('/together');

	function isCurrent(href: string): boolean {
		return page.url.pathname === href;
	}

	function linkId(destination: Destination): string {
		return `${navigationId}-${destination.id}`;
	}

	const current = $derived(destinations.find((destination) => isCurrent(destination.href)));
</script>

<svelte:head>
	<meta name="theme-color" content={themeColor} />
</svelte:head>

<div
	class={[
		'flex min-h-dvh flex-col bg-background px-(--screen-border-x) pt-(--screen-border-y) text-fg',
		immersive
			? 'pb-(--screen-border-y)'
			: 'pb-[calc(var(--spacing)*16+var(--screen-border-y))] md:pb-(--screen-border-y)'
	]}
>
	<SkipNav href="#content" class={NOT_NAVIGABLE}>{m.skip_to_content()}</SkipNav>
	<header
		hidden={immersive}
		data-always-in-view
		class="sticky top-(--screen-border-y) z-30 flex h-16 items-center gap-4 border-b border-border glass px-4 before:absolute before:inset-x-0 before:bottom-full before:h-(--screen-border-y) before:bg-background sm:px-8"
	>
		<!-- Branding only: Home is in the navigation. Its text names the app once to assistive technology. -->
		<span class="cursor-default px-2 select-none">
			<Wordmark />
		</span>
		<nav
			aria-label={m.navigation_label()}
			class="hidden md:block"
			data-focus={current === undefined ? undefined : linkId(current)}
			data-block-exit="left"
		>
			<ul class="flex items-center gap-1">
				{#each destinations as destination (destination.href)}
					<li>
						<a
							id={linkId(destination)}
							href={destination.href}
							aria-current={isCurrent(destination.href) ? 'page' : undefined}
							class={buttonVariants({
								variant: 'ghost',
								size: 'lg',
								className: 'aria-[current=page]:bg-active aria-[current=page]:text-fg'
							})}
						>
							{destination.label}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
		<span class="ms-auto flex items-center gap-1">
			<Tooltip content={m.navigation_together()}>
				{#snippet trigger(props)}
					<a
						{...props}
						href={togetherHref}
						aria-label={m.navigation_together()}
						aria-current={page.url.pathname.startsWith(togetherHref) ? 'page' : undefined}
						class={iconButtonVariants({
							size: 'lg',
							className: 'aria-[current=page]:bg-active aria-[current=page]:text-fg'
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
							className: 'aria-[current=page]:bg-active aria-[current=page]:text-fg'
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
							className: 'aria-[current=page]:bg-active aria-[current=page]:text-fg'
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
	<footer
		hidden={immersive}
		class="flex flex-wrap items-center gap-4 border-t border-border px-4 py-6 sm:px-8"
	>
		<a href={resolve('/about')} class={buttonVariants({ variant: 'link', size: 'lg' })}>
			{m.navigation_about()}
		</a>
	</footer>
	<BottomNavigation
		label={m.navigation_label()}
		class={immersive
			? 'hidden'
			: 'inset-x-(--screen-border-x) bottom-(--screen-border-y) md:hidden'}
		items={destinations.map((destination) => ({
			label: destination.label,
			href: destination.href,
			active: isCurrent(destination.href),
			icon: destination.icon
		}))}
	/>
</div>

{#snippet homeIcon()}<HomeIcon />{/snippet}
{#snippet moviesIcon()}<MoviesIcon />{/snippet}
{#snippet seriesIcon()}<SeriesIcon />{/snippet}
{#snippet animeIcon()}<AnimeIcon />{/snippet}
{#snippet searchIcon()}<SearchIcon />{/snippet}
{#snippet libraryIcon()}<LibraryIcon />{/snippet}
