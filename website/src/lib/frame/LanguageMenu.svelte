<!--
@component
The language menu of the header: its button shows the page's language (its code, with the
language's name for assistive technology), and its menu names each language in that language,
the page's own checked. Choosing another loads the current page afresh in that language, so the
whole document, `<html lang>` included, is in the new language.
-->
<script lang="ts">
	import { buttonVariants, Menu, MenuItem } from 'horizon-design';
	import CheckIcon from '~icons/mingcute/check-line';
	import DownIcon from '~icons/mingcute/down-small-line';
	import TranslateIcon from '~icons/mingcute/translate-2-line';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLocale, locales } from '#lib/i18n/messages/runtime.js';
	import { pathInLocale } from './links.ts';

	const current = getLocale();

	function choose({ value }: { value: string }): void {
		const locale = locales.find((candidate) => candidate === value);
		if (locale === undefined || locale === current) return;
		location.assign(pathInLocale(page.url.pathname, locale));
	}
</script>

<Menu
	triggerClass={buttonVariants({ variant: 'ghost', size: 'lg', className: 'gap-1 px-3' })}
	onSelect={choose}
>
	{#snippet trigger()}
		<TranslateIcon aria-hidden="true" />
		<span aria-hidden="true">{current.toUpperCase()}</span>
		<span class="sr-only">{m.language_current({ name: m.language_name() })}</span>
		<DownIcon aria-hidden="true" />
	{/snippet}
	{#each locales as locale (locale)}
		<MenuItem value={locale} lang={locale} aria-current={locale === current ? 'true' : undefined}>
			{m.language_name({}, { locale })}
			{#if locale === current}
				<CheckIcon class="ms-auto" aria-hidden="true" />
			{/if}
		</MenuItem>
	{/each}
</Menu>
