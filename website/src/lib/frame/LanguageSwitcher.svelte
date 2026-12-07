<!--
@component
The language switcher: a link to the current page in each other language, named in that
language (and marked as such, `lang` and `hreflang`, so screen readers say it right). Following it
loads the page afresh, so the whole document, `<html lang>` included, is in the new language.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import TranslateIcon from '~icons/mingcute/translate-2-line';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLocale, locales } from '#lib/i18n/messages/runtime.js';
	import { pathInLocale } from './links.ts';

	const otherLocales = $derived(locales.filter((locale) => locale !== getLocale()));
</script>

<ul class="flex items-center gap-1" aria-label={m.language_label()}>
	{#each otherLocales as locale (locale)}
		<li>
			<a
				href={pathInLocale(page.url.pathname, locale)}
				hreflang={locale}
				lang={locale}
				data-sveltekit-reload
				class={buttonVariants({ variant: 'ghost', size: 'lg', className: 'min-h-12' })}
			>
				<TranslateIcon aria-hidden="true" />
				{m.language_name({}, { locale })}
			</a>
		</li>
	{/each}
</ul>
