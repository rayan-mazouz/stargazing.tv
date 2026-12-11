<!--
@component
The frame around every page: a link that skips to the content, the header (the wordmark linking
home, the link to the download page, horizon-design's theme switch, smaller than the touch
density draws it) on a translucent,
blurred band that stays at the top, and the page in `<main>`. The header holds one line at every
width: on a phone, the download link shows its icon alone, named by its tooltip. With reduced
transparency, the band is opaque. It starts horizon-design's theme controller, which applies the
mode chosen with the theme switch (saved in `localStorage`) and follows the system until one is
chosen.
-->
<script lang="ts">
	import {
		buttonVariants,
		iconButtonVariants,
		SkipNav,
		theme,
		ThemeSwitch,
		Tooltip
	} from 'horizon-design';
	import type { Snippet } from 'svelte';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import { localizedPath } from './links.ts';
	import ThemeColor from './ThemeColor.svelte';
	import Wordmark from './Wordmark.svelte';

	let { children }: { children: Snippet } = $props();

	const downloadPath = $derived(localizedPath('/download'));
	const onDownloadPage = $derived(page.url.pathname === downloadPath);
	const current = 'aria-[current=page]:bg-active aria-[current=page]:text-fg';
</script>

<ThemeColor />

<div class="flex min-h-dvh flex-col bg-background text-fg" {@attach () => theme.initialize()}>
	<SkipNav href="#content">{m.skip_to_content()}</SkipNav>
	<header
		class="sticky top-0 z-20 border-b border-border bg-background/75 backdrop-blur-xl backdrop-saturate-150 reduced-transparency:bg-background reduced-transparency:backdrop-blur-none"
	>
		<div class="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
			<a
				href={localizedPath('/')}
				class={buttonVariants({ variant: 'ghost', size: 'lg', className: 'shrink-0 px-2' })}
			>
				<Wordmark class="text-xl sm:text-2xl" />
			</a>
			<div class="flex items-center gap-1">
				<nav aria-label={m.navigation_label()}>
					<a
						href={downloadPath}
						aria-current={onDownloadPage ? 'page' : undefined}
						class={buttonVariants({
							variant: 'ghost',
							size: 'lg',
							className: `${current} max-sm:hidden`
						})}
					>
						<DownloadIcon aria-hidden="true" />
						{m.navigation_download()}
					</a>
					<Tooltip content={m.navigation_download()}>
						{#snippet trigger(props)}
							<a
								{...props}
								href={downloadPath}
								aria-current={onDownloadPage ? 'page' : undefined}
								aria-label={m.navigation_download()}
								class={iconButtonVariants({
									variant: 'ghost',
									size: 'lg',
									className: `${current} sm:hidden`
								})}
							>
								<DownloadIcon aria-hidden="true" />
							</a>
						{/snippet}
					</Tooltip>
				</nav>
				<!-- Smaller than the touch density's 48 px: 40 px buttons, the height of a large button. -->
				<span
					class="contents [&_[data-slot=theme-switch-button]]:size-10 [&_[data-slot=theme-switch-button]_svg]:size-4.5"
				>
					<ThemeSwitch
						size="sm"
						labels={{
							group: m.theme_label(),
							system: m.theme_system(),
							dark: m.theme_dark(),
							light: m.theme_light()
						}}
					/>
				</span>
			</div>
		</div>
	</header>
	<main id="content" tabindex="-1" class="flex-1 focus-visible:outline-none">
		{@render children()}
	</main>
</div>
