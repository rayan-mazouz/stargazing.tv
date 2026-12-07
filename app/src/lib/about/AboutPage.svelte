<!--
@component
The About page: what the app is, and its version.
-->
<script lang="ts">
	import { version } from '$app/env';
	import { m } from '#lib/i18n/messages/messages.js';
	import Wordmark from '#lib/shell/Wordmark.svelte';
</script>

<svelte:head>
	<title>{m.page_title({ page: m.navigation_about() })}</title>
</svelte:head>

<div class="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-12 sm:px-8">
	<h1 class="sr-only">{m.navigation_about()}</h1>
	<Wordmark />
	<p class="text-xl text-fg">{m.about_summary()}</p>
	<p class="text-lg text-fg-2">{m.about_privacy()}</p>
	<dl class="grid grid-cols-[auto_1fr] gap-x-6 text-md">
		<dt class="text-muted">{m.about_version()}</dt>
		<dd class="select-text">{version}</dd>
	</dl>
</div>
