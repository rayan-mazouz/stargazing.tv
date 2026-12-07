<!--
@component
The frame around every page: a link that skips to the content, the header (the wordmark linking
home, the link to the download page, the language switcher) on a translucent, blurred band that
stays at the top, the page in `<main>`, and the footer. With reduced transparency, the band is
opaque.
-->
<script lang="ts">
	import { buttonVariants, SkipNav } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import LanguageSwitcher from './LanguageSwitcher.svelte';
	import { localizedPath } from './links.ts';
	import SiteFooter from './SiteFooter.svelte';
	import Wordmark from './Wordmark.svelte';

	let { children }: { children: Snippet } = $props();

	const downloadPath = $derived(localizedPath('/download'));
	const onDownloadPage = $derived(page.url.pathname === downloadPath);
</script>

<div class="flex min-h-dvh flex-col bg-background text-fg">
	<SkipNav href="#content">{m.skip_to_content()}</SkipNav>
	<header
		class="sticky top-0 z-20 border-b border-border bg-background/75 backdrop-blur-xl backdrop-saturate-150 reduced-transparency:bg-background reduced-transparency:backdrop-blur-none"
	>
		<div
			class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-1.5 sm:px-6"
		>
			<a
				href={localizedPath('/')}
				class={buttonVariants({ variant: 'ghost', size: 'lg', className: 'min-h-12 px-2' })}
			>
				<Wordmark />
			</a>
			<div class="flex items-center gap-1">
				<nav aria-label={m.navigation_label()}>
					<a
						href={downloadPath}
						aria-current={onDownloadPage ? 'page' : undefined}
						class={buttonVariants({
							variant: 'ghost',
							size: 'lg',
							className: 'min-h-12 aria-[current=page]:bg-active aria-[current=page]:text-fg'
						})}
					>
						<DownloadIcon aria-hidden="true" />
						{m.navigation_download()}
					</a>
				</nav>
				<LanguageSwitcher />
			</div>
		</div>
	</header>
	<main id="content" tabindex="-1" class="flex-1 focus-visible:outline-none">
		{@render children()}
	</main>
	<SiteFooter />
</div>
