<!--
@component
The screen border's sliders (AGENTS.md, Input, focus and navigation): one per edge, from 0 to the
largest border in steps of 1 %, each change applied at once and saved. They stand one under
another, so up and down on a remote move between them while left and right change the focused
one. The screen-border setup's own: the border never changes without its frame showing.
-->
<script lang="ts">
	import { Slider } from 'horizon-design';
	import { formatPercent } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { FOCUS_GROUP, WHOLE_AREA } from '#lib/input/spatial-navigation.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { MAXIMUM_SCREEN_BORDER, SCREEN_EDGES, type ScreenEdge } from '#lib/library/settings.ts';

	let {
		valueClass
	}: {
		/** Classes of each slider's value. */
		valueClass: string;
	} = $props();

	const settings = getSettings();

	const EDGE_LABELS: Readonly<Record<ScreenEdge, () => string>> = {
		top: m.screen_border_top,
		bottom: m.screen_border_bottom,
		left: m.screen_border_left,
		right: m.screen_border_right
	};
</script>

<div class="flex w-full flex-col gap-4">
	{#each SCREEN_EDGES as edge (edge)}
		<Slider
			{...WHOLE_AREA}
			class={FOCUS_GROUP}
			label={EDGE_LABELS[edge]()}
			min={0}
			max={MAXIMUM_SCREEN_BORDER}
			step={1}
			value={[settings.screenBorder[edge]]}
			getAriaValueText={(details: { value: number }) => formatPercent(details.value)}
			onValueChange={(details) => {
				settings.setScreenBorder(edge, details.value[0] ?? 0);
			}}
		>
			<span class={['self-end tabular-nums', valueClass]}>
				{formatPercent(settings.screenBorder[edge])}
			</span>
		</Slider>
	{/each}
</div>
