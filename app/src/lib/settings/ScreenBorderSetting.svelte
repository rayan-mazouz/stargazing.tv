<!--
@component
The "Screen border" setting, in Settings > Appearance and on the welcome screen: a button that
opens the screen-border setup, the only place the border changes, since its frame must show while
it does (AGENTS.md, Input, focus and navigation).
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getScreenBorder } from '#lib/shell/screen-border.svelte.ts';

	const screenBorder = getScreenBorder();
	const id = $props.id();
</script>

<div
	role="group"
	aria-labelledby="{id}-label"
	class="flex flex-wrap items-center justify-between gap-4"
>
	<span class="flex flex-col gap-1">
		<span id="{id}-label" class="text-md font-medium">{m.settings_screen_border()}</span>
		<span class="text-sm text-muted">{m.settings_screen_border_hint()}</span>
	</span>
	<Button
		variant="tint"
		size="lg"
		onclick={() => {
			screenBorder.openSetup();
		}}
	>
		{m.settings_screen_border_setup()}
	</Button>
</div>
