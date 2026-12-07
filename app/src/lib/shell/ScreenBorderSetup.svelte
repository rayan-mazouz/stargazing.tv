<!--
@component
The screen-border setup (AGENTS.md, Input, focus and navigation): a screen over the whole app
with a frame drawn along the screen border, and arrows pointing at each of its edges. The user
widens the border with the slider (left and right on a remote) until every edge of the frame
shows, then presses Done; Back closes it too. Focus starts on the slider and stays in the setup.
-->
<script lang="ts">
	import { Button, Slider } from 'horizon-design';
	import DownIcon from '~icons/mingcute/arrow-down-line';
	import LeftIcon from '~icons/mingcute/arrow-left-line';
	import RightIcon from '~icons/mingcute/arrow-right-line';
	import UpIcon from '~icons/mingcute/arrow-up-line';
	import { formatPercent } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { FOCUS_GROUP, WHOLE_AREA } from '#lib/input/spatial-navigation.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { MAXIMUM_SCREEN_BORDER } from '#lib/library/settings.ts';
	import { getScreenBorder } from './screen-border.svelte.ts';

	const settings = getSettings();
	const screenBorder = getScreenBorder();
	const id = $props.id();

	/** Starts on the slider, which the arrows move at once, once Ark has drawn its thumb. */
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
	class="fixed inset-0 z-80 bg-background"
	{@attach focusSlider}
>
	<div
		aria-hidden="true"
		class="pointer-events-none fixed inset-x-(--screen-border-x) inset-y-(--screen-border-y) flex flex-col justify-between border-4 border-primary p-2 text-primary"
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
			<Slider
				{...WHOLE_AREA}
				label={m.settings_screen_border()}
				class="{FOCUS_GROUP} w-full"
				min={0}
				max={MAXIMUM_SCREEN_BORDER}
				step={1}
				value={[settings.screenBorder]}
				getAriaValueText={(details: { value: number }) => formatPercent(details.value)}
				onValueChange={(details) => {
					settings.setScreenBorder(details.value[0] ?? 0);
				}}
			>
				<span class="self-end text-lg font-medium tabular-nums">
					{formatPercent(settings.screenBorder)}
				</span>
			</Slider>
			<Button variant="primary" size="lg" onclick={screenBorder.closeSetup}>
				{m.action_done()}
			</Button>
		</div>
	</div>
</div>
