<!--
@component
The live region that announces when a download finishes or fails (AGENTS.md, Accessibility),
whatever page is open: downloads run in the background.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import { downloadName, failureText } from './download-text.ts';
	import { getDownloads } from './downloads-state.svelte.ts';

	const downloads = getDownloads();

	const announcement = $derived.by(() => {
		const event = downloads.lastEvent;
		if (event === undefined) return '';
		const name = downloadName(event.download);
		return event.kind === 'finished'
			? m.downloads_finished({ name })
			: m.downloads_failed({ name, reason: failureText(event.download.failure ?? 'failed') });
	});
</script>

<p role="status" class="sr-only">{announcement}</p>
