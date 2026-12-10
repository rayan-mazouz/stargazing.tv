<!--
@component
The screen-border setup (AGENTS.md, Input, focus and navigation): a screen over the whole app
with a frame drawn along the screen border, and arrows pointing at each of its edges. The user
widens each edge's border with its slider (up and down on a remote go from one to the next, left
and right change it) until every edge of the frame shows, then presses Done; Back closes it too.
Focus starts on the first slider and stays in the setup.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import DownIcon from '~icons/mingcute/arrow-down-line';
	import LeftIcon from '~icons/mingcute/arrow-left-line';
	import RightIcon from '~icons/mingcute/arrow-right-line';
	import UpIcon from '~icons/mingcute/arrow-up-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getScreenBorder } from './screen-border.svelte.ts';
	import ScreenBorderSliders from './ScreenBorderSliders.svelte';

	const screenBorder = getScreenBorder();
	const id = $props.id();

	/** Starts on the first slider, which the arrows move at once, once Ark has drawn its thumb. */
	function focusSlider(dialog: HTMLElement): () => void {
		const frame = requestAnimationFrame(() => {
			dialog.querySelector<HTMLElement>('[role="slider"]')?.focus();
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}
</script>

<div
	role="dialog"
	aria-modal="true"
	aria-labelledby="{id}-title"
	aria-describedby="{id}-message"
	class="fixed inset-0 z-80 overflow-y-auto bg-background"
	{@attach focusSlider}
>
	<div
		aria-hidden="true"
		class="pointer-events-none fixed top-(--screen-border-top) right-(--screen-border-right) bottom-(--screen-border-bottom) left-(--screen-border-left) flex flex-col justify-between border-4 border-primary p-2 text-primary"
	>
		<UpIcon class="size-8 self-center" />
		<div class="flex justify-between">
			<LeftIcon class="size-8" />
			<RightIcon class="size-8" />
		</div>
		<DownIcon class="size-8 self-center" />
	</div>
	<div class="grid size-full place-items-center px-16 py-20">
		<div class="flex w-full max-w-xl flex-col items-center gap-6 text-center">
			<h2 id="{id}-title" class="text-3xl font-bold">{m.screen_border_setup_title()}</h2>
			<p id="{id}-message" class="text-lg text-fg-2">{m.screen_border_setup_message()}</p>
			<ScreenBorderSliders valueClass="text-lg font-medium" />
			<Button variant="primary" size="lg" onclick={screenBorder.closeSetup}>
				{m.action_done()}
			</Button>
		</div>
	</div>
</div>
