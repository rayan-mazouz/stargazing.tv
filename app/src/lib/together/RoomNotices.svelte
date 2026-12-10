<!--
@component
The room's notices (AGENTS.md, Who changed what): what another participant changed ("Alex
paused"), who joined or left, the connection lost and back. Each shows for a few seconds at the
bottom of the screen, below the ones before it still showing, and is announced through a live
region: notices that come together are all read.
-->
<script lang="ts">
	import { getTogether } from './together.svelte.ts';

	/** How long a notice shows. */
	const NOTICE_DURATION_MS = 4000;

	const together = getTogether();

	const notices = $derived(together.room?.notices ?? []);

	/** Hides a notice once it is old. */
	function hideLater(element: HTMLElement): () => void {
		const timer = setTimeout(() => {
			element.hidden = true;
		}, NOTICE_DURATION_MS);
		return () => {
			clearTimeout(timer);
		};
	}
</script>

<div
	role="status"
	class="pointer-events-none fixed right-(--screen-border-right) bottom-[calc(var(--spacing)*20+var(--screen-border-bottom))] left-(--screen-border-left) z-40 flex flex-col items-center gap-2 px-4 md:bottom-[calc(var(--spacing)*6+var(--screen-border-bottom))]"
>
	{#each notices as notice (notice.id)}
		<p {@attach hideLater} class="rounded-full glass px-4 py-2 text-md text-fg shadow-md">
			{notice.text}
		</p>
	{/each}
</div>
