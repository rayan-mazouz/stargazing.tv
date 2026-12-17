<!--
@component
The welcome screen, over the whole app on the first start, in two steps: first how the app looks
(light, dark or the system's, and a colour theme), which changes live behind the choices, then
the languages the user watches in (the audio language, and the preferred subtitle language), so
each step's button stays in sight on a phone; then the user starts. Back starts too, keeping what
is chosen. Everything here stays in Settings (Appearance, Playback and Subtitles). Focus starts on
each step's first choice and stays in the screen.
-->
<script lang="ts">
	import { Button, ThemeSwitch } from 'horizon-design';
	import ColourThemeSetting from '#lib/colour-themes/ColourThemeSetting.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import AudioLanguageSetting from '#lib/settings/AudioLanguageSetting.svelte';
	import SubtitleLanguageSetting from '#lib/settings/SubtitleLanguageSetting.svelte';
	import Wordmark from './Wordmark.svelte';

	let { onstart }: { onstart: () => void } = $props();

	const id = $props.id();

	/** The step shown: the app's look, then the languages. */
	let step = $state<'look' | 'languages'>('look');

	/** Starts on the step's first choice, once it is drawn. */
	function focusFirstChoice(content: HTMLElement): () => void {
		const frame = requestAnimationFrame(() => {
			content.querySelector<HTMLElement>('[role="radiogroup"] input, button')?.focus();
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
>
	{#key step}
		<div
			class="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-8 px-6 py-12"
			{@attach focusFirstChoice}
		>
			<div class="flex flex-col gap-3">
				<Wordmark />
				{#if step === 'look'}
					<h1 id="{id}-title" class="text-3xl font-bold">{m.welcome_title()}</h1>
					<p id="{id}-message" class="text-lg text-fg-2">{m.welcome_message()}</p>
				{:else}
					<h1 id="{id}-title" class="text-3xl font-bold">{m.welcome_languages_title()}</h1>
					<p id="{id}-message" class="text-lg text-fg-2">{m.welcome_languages_message()}</p>
				{/if}
			</div>
			{#if step === 'look'}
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
				<Button
					variant="primary"
					size="lg"
					class="self-start"
					onclick={() => {
						step = 'languages';
					}}
				>
					{m.welcome_next()}
				</Button>
			{:else}
				<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
					<AudioLanguageSetting />
					<SubtitleLanguageSetting />
				</div>
				<Button variant="primary" size="lg" class="self-start" onclick={onstart}>
					{m.welcome_start()}
				</Button>
			{/if}
		</div>
	{/key}
</div>
