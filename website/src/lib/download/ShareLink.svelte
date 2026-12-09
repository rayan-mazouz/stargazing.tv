<!--
@component
The download page's shareable link, once an invite code works: the page's address with the code
in its fragment (`/download#code=…`), which opens the downloads straight away, with a button to
copy it, and a word that anyone with it can download the app.
-->
<script lang="ts">
	import { Clipboard } from 'horizon-design';
	import { PUBLIC_WEBSITE_ORIGIN } from '$app/env/public';
	import { localizedPath } from '#lib/frame/links.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { downloadFragment } from '#lib/releases/download-fragment.ts';

	let {
		code
	}: {
		/** The invite code, normalized. */
		code: string;
	} = $props();

	const link = $derived(
		new URL(`${localizedPath('/download')}${downloadFragment(code)}`, PUBLIC_WEBSITE_ORIGIN).href
	);
</script>

<div class="flex flex-col gap-2">
	<Clipboard
		value={link}
		label={m.download_share_label()}
		translations={{
			triggerLabel: (copied: boolean) =>
				copied ? m.download_share_copied() : m.download_share_copy()
		}}
	/>
	<p class="text-md text-fg-2">{m.download_share_hint()}</p>
</div>
