<!--
@component
The trailer dialog (AGENTS.md, Trailers): YouTube's embedded player, from
`www.youtube-nocookie.com`, in a sandboxed frame, playing the title's trailer. The frame exists
only while the dialog is open, so closing it stops the video and unloads the player. The shell
clears what the player left (cookies, storage) when the dialog opens, before the frame loads (in
case the closing player of an earlier trailer wrote more after its clearing), and once the frame
is gone. Focus stays in our document (the dialog's close button) for remotes and controllers.
-->
<script lang="ts">
	import { Dialog } from 'horizon-design';
	import type { Trailer } from '#lib/catalog/trailer.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { clearTrailerPlayer } from '#lib/platform/trailer-player.ts';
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

	/** Clears the player's data when its frame is removed: the dialog closed, or the page changed. */
	function clearOnRemoval(): () => void {
		return () => {
			void clearTrailerPlayer();
		};
	}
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
			{#await clearTrailerPlayer() then}
				<iframe
					src={youTubeEmbedUrl(trailer.youTubeId)}
					title={trailer.name ?? m.trailer_frame_title({ title: titleName })}
					sandbox="allow-scripts allow-same-origin allow-presentation"
					allow="autoplay; fullscreen; picture-in-picture"
					referrerpolicy="strict-origin-when-cross-origin"
					allowfullscreen
					class="size-full border-0"
					{@attach clearOnRemoval}
				></iframe>
			{/await}
		{/if}
	</div>
</Dialog>
