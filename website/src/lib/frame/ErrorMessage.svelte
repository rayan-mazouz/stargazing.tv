<!--
@component
What a page says when there is nothing to show: "Page not found" for a 404 (an unknown address,
or an invite link whose room code isn't one), a generic message for anything else, each with a
way back to the home page. The developer's message from SvelteKit is never shown.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import { errorTitle } from './error-title.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { localizedPath } from './links.ts';

	let { status }: { status: number } = $props();

	const notFound = $derived(status === 404);
	const title = $derived(errorTitle(status));
	const message = $derived(notFound ? m.not_found_message() : m.error_message());
</script>

<section class="mx-auto flex max-w-xl flex-col items-start gap-4 px-4 py-24 sm:px-6">
	<h1 class="text-4xl font-bold tracking-tight">{title}</h1>
	<p class="text-lg text-fg-2">{message}</p>
	<a href={localizedPath('/')} class={buttonVariants({ variant: 'primary', size: 'lg' })}>
		{m.back_home()}
	</a>
</section>
