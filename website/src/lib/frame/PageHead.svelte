<!--
@component
A page's `<head>` entries: its title and description, and, for a page search engines should list,
its canonical address, absolute on the website's origin. A page that shouldn't be listed (an invite, which carries a
private room code, or the not-found page) gets `noindex` instead.
-->
<script lang="ts">
	import { PUBLIC_WEBSITE_ORIGIN } from '$app/env/public';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import { absoluteUrl } from './links.ts';

	let {
		title,
		description,
		indexed
	}: {
		/** The page's name, before the site's; `undefined` for the home page, titled by the site's name alone. */
		title: string | undefined;
		/** What the page is about, for search results. */
		description?: string;
		/** Whether search engines should list the page. */
		indexed: boolean;
	} = $props();

	const fullTitle = $derived(title === undefined ? m.site_name() : m.page_title({ page: title }));
	const pathname = $derived(page.url.pathname);
</script>

<svelte:head>
	<title>{fullTitle}</title>
	{#if description !== undefined}
		<meta name="description" content={description} />
	{/if}
	{#if indexed}
		<link rel="canonical" href={absoluteUrl(PUBLIC_WEBSITE_ORIGIN, pathname)} />
	{:else}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>
