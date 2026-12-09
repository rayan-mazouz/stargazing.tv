<!--
@component
The frame around every page: a link that skips to the content, the header (the wordmark linking
home, the link to the download page, the language switcher, the theme switch) on a translucent,
blurred band that stays at the top, the page in `<main>`, and the footer. With reduced
transparency, the band is opaque. It starts horizon-design's theme controller, which applies the
mode chosen with the theme switch (saved in `localStorage`) and follows the system until one is
chosen.
-->
<script lang="ts">
	import { buttonVariants, SkipNav, theme, ThemeSwitch } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import LanguageSwitcher from './LanguageSwitcher.svelte';
	import { localizedPath } from './links.ts';
	import SiteFooter from './SiteFooter.svelte';
	import ThemeColor from './ThemeColor.svelte';
	import Wordmark from './Wordmark.svelte';

	let { children }: { children: Snippet } = $props();

	const downloadPath = $derived(localizedPath('/download'));
	const onDownloadPage = $derived(page.url.pathname === downloadPath);
</script>

<ThemeColor />

<div class="flex min-h-dvh flex-col bg-background text-fg" {@attach () => theme.initialize()}>
	<SkipNav href="#content">{m.skip_to_content()}</SkipNav>
	<header
		class="sticky top-0 z-20 border-b border-border bg-background/75 backdrop-blur-xl backdrop-saturate-150 reduced-transparency:bg-background reduced-transparency:backdrop-blur-none"
	>
		<div
			class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-1.5 sm:px-6"
		>
			<a
				href={localizedPath('/')}
				class={buttonVariants({ variant: 'ghost', size: 'lg', className: 'px-2' })}
			>
				<Wordmark />
			</a>
			<div class="flex flex-wrap items-center gap-1">
				<nav aria-label={m.navigation_label()}>
					<a
						href={downloadPath}
						aria-current={onDownloadPage ? 'page' : undefined}
						class={buttonVariants({
							variant: 'ghost',
							size: 'lg',
							className: 'aria-[current=page]:bg-active aria-[current=page]:text-fg'
						})}
					>
						<DownloadIcon aria-hidden="true" />
						{m.navigation_download()}
					</a>
				</nav>
				<LanguageSwitcher />
				<ThemeSwitch
					labels={{
						group: m.theme_label(),
						system: m.theme_system(),
						dark: m.theme_dark(),
						light: m.theme_light()
					}}
				/>
			</div>
		</div>
	</header>
	<main id="content" tabindex="-1" class="flex-1 focus-visible:outline-none">
		{@render children()}
	</main>
	<SiteFooter />
</div>
