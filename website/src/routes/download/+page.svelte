<!--
@component
The download page, at `/download` (and `/fr/download`): the latest release, as the website was
built with it.
-->
<script lang="ts">
	import { latestRelease } from 'virtual:latest-release';
	import { PUBLIC_RELEASES_REPOSITORY } from '$app/env/public';
	import DownloadPage from '#lib/download/DownloadPage.svelte';
	import PageHead from '#lib/frame/PageHead.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
</script>

<PageHead title={m.download_title()} description={m.download_description()} indexed={true} />
<DownloadPage repository={PUBLIC_RELEASES_REPOSITORY} release={latestRelease} />
