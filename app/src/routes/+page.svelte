<!--
@component
The home page. Its rows (continue watching, the watchlist, trending titles) come with the
catalog; until then it holds only its heading, for screen readers and the document outline.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
</script>

<svelte:head>
	<title>{m.app_name()}</title>
	<meta name="description" content={m.app_tagline()} />
</svelte:head>

<h1 class="sr-only">{m.home_title()}</h1>
