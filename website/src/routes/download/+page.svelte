<!--
@component
The download page, at `/download` (and `/fr/download`): the invite code's form, then the latest
release's builds the code unlocks, read in the browser from the download bucket.
-->
<script lang="ts">
	import DownloadPage from '#lib/download/DownloadPage.svelte';
	import PageHead from '#lib/frame/PageHead.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
</script>

<PageHead title={m.download_title()} description={m.download_description()} indexed={true} />
<DownloadPage />
