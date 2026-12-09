<!--
@component
The room's notices (AGENTS.md, Who changed what): what another participant changed ("Alex
paused"), who joined or left, the connection lost and back. Each shows for a few seconds at the
bottom of the screen, and is announced through a live region.
-->
<script lang="ts">
	import { getTogether } from './together.svelte.ts';

	/** How long a notice shows. */
	const NOTICE_DURATION_MS = 4000;

	const together = getTogether();

	const notice = $derived(together.room?.notice);

	/** Hides a notice once it is old (a newer one replaces its element). */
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
	class="pointer-events-none fixed inset-x-(--screen-border-x) bottom-[calc(var(--spacing)*20+var(--screen-border-y))] z-40 flex justify-center px-4 md:bottom-[calc(var(--spacing)*6+var(--screen-border-y))]"
>
	{#if notice !== undefined}
		{#key notice.id}
			<p {@attach hideLater} class="rounded-full glass px-4 py-2 text-md text-fg shadow-md">
				{notice.text}
			</p>
		{/key}
	{/if}
</div>
