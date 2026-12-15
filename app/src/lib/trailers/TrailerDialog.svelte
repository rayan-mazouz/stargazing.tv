<!--
@component
The trailer dialog (AGENTS.md, Trailers): YouTube's embedded player, from
`www.youtube-nocookie.com`, in a sandboxed frame, playing the title's trailer. The frame exists
only while the dialog is open, so closing it stops the video and unloads the player. The shell
clears what the player left (cookies, storage) when the dialog opens, before the frame loads (in
case the closing player of an earlier trailer wrote more after its clearing), and once the frame
is gone. A spinner shows until the frame has loaded, never while the dialog closes. The close
button draws above the frame, so its focus ring shows whole. Focus stays in our document for remotes and controllers: spatial navigation never enters
the frame, and Back closes the dialog. The dialog keeps within the screen border.
-->
<script lang="ts">
	import { Dialog, Spinner } from 'horizon-design';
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

	/**
	 * How long the frame waits for the shell to clear the player's data before it loads anyway: the
	 * clearing at close and at start is what keeps nothing behind, so a shell that never answers
	 * must not leave the dialog blank.
	 */
	const CLEAR_WAIT_MS = 3000;

	/** Whether the frame has loaded YouTube's player: a spinner shows until then. */
	let loaded = $state(false);

	/** Clears the player's data before its frame loads, waiting at most {@link CLEAR_WAIT_MS}. */
	async function clearBeforeLoading(): Promise<void> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const waited = new Promise<void>((resolve) => {
			timer = setTimeout(resolve, CLEAR_WAIT_MS);
		});
		await Promise.race([clearTrailerPlayer(), waited]);
		clearTimeout(timer);
	}

	/**
	 * Clears the player's data when its frame is removed (the dialog closed, or the page changed),
	 * and shows the spinner again for the next opening.
	 */
	function clearOnRemoval(): () => void {
		return () => {
			loaded = false;
			void clearTrailerPlayer();
		};
	}
</script>

<Dialog
	bind:open
	title={m.trailer_dialog_title({ title: titleName })}
	closeLabel={m.action_close()}
	class="w-[min(64rem,calc(100vw-2rem-var(--screen-border-left)-var(--screen-border-right)))] max-w-none [&_[data-slot=dialog-close]]:z-10"
	lazyMount
	unmountOnExit
>
	<div class="relative aspect-video w-full overflow-hidden rounded-lg bg-sunken">
		{#if open && !loaded}
			<div class="absolute inset-0 grid place-items-center">
				<Spinner size="xl" label={m.trailer_loading()} />
			</div>
		{/if}
		{#if open}
			{#await clearBeforeLoading() then}
				<iframe
					src={youTubeEmbedUrl(trailer.youTubeId)}
					title={trailer.name ?? m.trailer_frame_title({ title: titleName })}
					sandbox="allow-scripts allow-same-origin allow-presentation"
					allow="autoplay; fullscreen; picture-in-picture"
					referrerpolicy="strict-origin-when-cross-origin"
					allowfullscreen
					class={['relative size-full border-0', !loaded && 'opacity-0']}
					onload={() => (loaded = true)}
					{@attach clearOnRemoval}
				></iframe>
			{/await}
		{/if}
	</div>
</Dialog>
