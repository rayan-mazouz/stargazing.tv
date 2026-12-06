<!--
@component
The page shown when a route fails: "Page not found" for a 404 (an unknown path, or an invalid id
in one), a generic message for anything else, each with a way back to the home page. The
developer's message from SvelteKit is never shown: the text comes from the message catalog.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import { resolve } from '$app/paths';
	import { m } from '#lib/i18n/messages/messages.js';

	let { status }: { status: number } = $props();

	const notFound = $derived(status === 404);
	const title = $derived(notFound ? m.not_found_title() : m.error_title());
	const message = $derived(notFound ? m.not_found_message() : m.error_message());
</script>

<svelte:head>
	<title>{m.page_title({ page: title })}</title>
</svelte:head>

<section class="mx-auto flex max-w-xl flex-col items-start gap-4 py-12">
	<h1 class="text-3xl font-semibold">{title}</h1>
	<p class="text-lg text-fg-2">{message}</p>
	<a href={resolve('/')} class={buttonVariants({ variant: 'primary', size: 'lg' })}>
		{m.error_back_home()}
	</a>
</section>
