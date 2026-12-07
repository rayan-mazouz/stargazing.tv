<!--
@component
The trailer dialog (AGENTS.md, Trailers): YouTube's embedded player, from
`www.youtube-nocookie.com`, in a sandboxed frame, playing the title's trailer. The frame exists
only while the dialog is open, so closing it stops the video and unloads the player. Focus stays
in our document (the dialog's close button) for remotes and controllers.
-->
<script lang="ts">
	import { Dialog } from 'horizon-design';
	import type { Trailer } from '#lib/catalog/trailer.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { youTubeEmbedUrl } from './youtube-embed.ts';

	let {
		trailer,
		titleName,
		open = $bindable(false)
	}: {
		trailer: Trailer;
		/** The name of the title the trailer is of. */
		titleName: string;
		open?: boolean;
	} = $props();
</script>

<Dialog
	bind:open
	title={m.trailer_dialog_title({ title: titleName })}
	closeLabel={m.action_close()}
	class="w-[min(64rem,calc(100vw-2rem))] max-w-none"
	lazyMount
	unmountOnExit
>
	<div class="aspect-video w-full overflow-hidden rounded-lg bg-sunken">
		{#if open}
			<iframe
				src={youTubeEmbedUrl(trailer.youTubeId)}
				title={trailer.name ?? m.trailer_frame_title({ title: titleName })}
				sandbox="allow-scripts allow-same-origin allow-presentation"
				allow="autoplay; fullscreen; picture-in-picture"
				referrerpolicy="strict-origin-when-cross-origin"
				allowfullscreen
				class="size-full border-0"
			></iframe>
		{/if}
	</div>
</Dialog>
