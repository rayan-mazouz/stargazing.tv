<!--
@component
The app's frame around every page: a link that skips to the content, the header with the wordmark
and the main navigation, and the page itself in `<main>`. It also keeps the browser's
`theme-color` in step with the theme in effect, from horizon-design's token values.
-->
<script lang="ts">
	import { buttonVariants, theme, SkipNav } from 'horizon-design';
	import { tokenValues } from 'horizon-design/tokens';
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import Wordmark from './Wordmark.svelte';

	let { children }: { children: Snippet } = $props();

	const homeHref = resolve('/');
	const themeColor = $derived(tokenValues[theme.resolved].background.hex);
	const isHome = $derived(page.url.pathname === homeHref);
</script>

<svelte:head>
	<meta name="theme-color" content={themeColor} />
</svelte:head>

<div class="flex min-h-dvh flex-col bg-background text-fg">
	<SkipNav href="#content">{m.skip_to_content()}</SkipNav>
	<header class="flex items-center gap-6 border-b border-border px-4 py-3 sm:px-6">
		<a
			href={homeHref}
			class={buttonVariants({
				variant: 'ghost',
				size: 'lg',
				className: 'min-h-12 px-2'
			})}
		>
			<Wordmark />
		</a>
		<nav aria-label={m.navigation_label()}>
			<ul class="flex items-center gap-2">
				<li>
					<a
						href={homeHref}
						aria-current={isHome ? 'page' : undefined}
						class={buttonVariants({
							variant: 'ghost',
							size: 'lg',
							className: 'min-h-12 aria-[current=page]:bg-active aria-[current=page]:text-fg'
						})}
					>
						{m.navigation_home()}
					</a>
				</li>
			</ul>
		</nav>
	</header>
	<main id="content" tabindex="-1" class="flex-1 px-4 py-8 focus-visible:outline-none sm:px-6">
		{@render children()}
	</main>
</div>
