<!--
@component
The welcome screen, over the whole app on the first start: the user picks how the app looks (light,
dark or the system's, and a colour theme), which changes live behind the choices, then starts;
Back starts too, keeping what is chosen. Everything here stays in Settings > Appearance. Focus
starts on the first choice and stays in the screen.
-->
<script lang="ts">
	import { Button, ThemeSwitch } from 'horizon-design';
	import ColourThemeSetting from '#lib/colour-themes/ColourThemeSetting.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import Wordmark from './Wordmark.svelte';

	let { onstart }: { onstart: () => void } = $props();

	const id = $props.id();

	/** Starts on the first choice, once the screen is drawn. */
	function focusFirstChoice(screen: HTMLElement): () => void {
		const frame = requestAnimationFrame(() => {
			screen.querySelector<HTMLElement>('[role="radiogroup"] input, button')?.focus();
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
	class="fixed inset-0 z-80 overflow-y-auto bg-background pt-(--screen-border-top) pr-(--screen-border-right) pb-(--screen-border-bottom) pl-(--screen-border-left)"
	{@attach focusFirstChoice}
>
	<div class="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-8 px-6 py-12">
		<div class="flex flex-col gap-3">
			<Wordmark />
			<h1 id="{id}-title" class="text-3xl font-bold">{m.welcome_title()}</h1>
			<p id="{id}-message" class="text-lg text-fg-2">{m.welcome_message()}</p>
		</div>
		<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
			<div class="flex flex-wrap items-center justify-between gap-4">
				<span class="text-md font-medium">{m.settings_theme()}</span>
				<ThemeSwitch
					size="md"
					labels={{
						group: m.settings_theme(),
						system: m.settings_theme_system(),
						dark: m.settings_theme_dark(),
						light: m.settings_theme_light()
					}}
				/>
			</div>
			<ColourThemeSetting />
		</div>
		<Button variant="primary" size="lg" class="self-start" onclick={onstart}>
			{m.welcome_start()}
		</Button>
	</div>
</div>
