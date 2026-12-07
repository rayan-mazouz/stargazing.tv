<!--
@component
The page shown when a route fails: "Page not found" for a 404 (an unknown path, an invalid id, or
a title the rules hide), the catalog's own message when TMDB couldn't be reached, with a retry
action where retrying makes sense, and a generic message for anything else; each with a way back to
the home page. The developer's message from SvelteKit is never shown: the text comes from the
message catalog.
-->
<script lang="ts">
	import { Button, buttonVariants } from 'horizon-design';
	import { resolve } from '$app/paths';
	import { canRetry, type CatalogError } from '#lib/catalog/catalog-error.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { catalogErrorMessage } from './catalog-error-message.ts';

	let {
		status,
		catalogError,
		onretry
	}: {
		status: number;
		/** The catalog failure behind the error, when there is one. */
		catalogError?: CatalogError | undefined;
		/** Loads the page again. */
		onretry: () => void;
	} = $props();

	const notFound = $derived(status === 404);
	const title = $derived(notFound ? m.not_found_title() : m.error_title());
	const message = $derived.by(() => {
		if (notFound) return m.not_found_message();
		return catalogError === undefined ? m.error_message() : catalogErrorMessage(catalogError);
	});
	const retry = $derived(catalogError !== undefined && canRetry(catalogError));
</script>

<svelte:head>
	<title>{m.page_title({ page: title })}</title>
</svelte:head>

<section class="mx-auto flex max-w-xl flex-col items-start gap-4 px-4 py-16">
	<h1 class="text-3xl font-semibold">{title}</h1>
	<p class="text-lg text-fg-2">{message}</p>
	<div class="flex flex-wrap gap-3">
		{#if retry}
			<Button variant="primary" size="lg" onclick={onretry}>{m.action_retry()}</Button>
		{/if}
		<a
			href={resolve('/')}
			class={buttonVariants({ variant: retry ? 'default' : 'primary', size: 'lg' })}
		>
			{m.error_back_home()}
		</a>
	</div>
</section>
