<!--
@component
The footer of every page: the wordmark and what the app is, the TMDB attribution its terms
require, and the links to the download page and to this page in the other languages.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import LanguageSwitcher from './LanguageSwitcher.svelte';
	import { localizedPath } from './links.ts';
	import Wordmark from './Wordmark.svelte';
</script>

<footer class="border-t border-border bg-sunken">
	<div
		class="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-6"
	>
		<div class="flex max-w-md flex-col gap-2">
			<Wordmark class="text-xl" />
			<p class="text-md text-fg-2">{m.footer_tagline()}</p>
			<p class="text-sm text-muted">{m.footer_tmdb_attribution()}</p>
		</div>
		<nav aria-label={m.footer_label()} class="flex flex-wrap items-center gap-1">
			<a
				href={localizedPath('/download')}
				class={buttonVariants({ variant: 'ghost', size: 'lg', className: 'min-h-12' })}
			>
				{m.navigation_download()}
			</a>
			<LanguageSwitcher />
		</nav>
	</div>
</footer>
