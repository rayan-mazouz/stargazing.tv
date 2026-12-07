<!--
@component
The not-found page, prerendered as `404.html` (and `fr/404.html`): Cloudflare Pages serves the
nearest one, with the status 404, for any address that isn't a page or a file.
-->
<script lang="ts">
	import { errorTitle } from '#lib/frame/error-title.ts';
	import ErrorMessage from '#lib/frame/ErrorMessage.svelte';
	import PageHead from '#lib/frame/PageHead.svelte';
</script>

<PageHead title={errorTitle(404)} indexed={false} />
<ErrorMessage status={404} />
