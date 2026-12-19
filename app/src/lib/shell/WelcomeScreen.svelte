<!--
@component
The welcome screen, over the whole app on the first start, in three steps, so each step's button
stays in sight on a phone: first how the app looks (light, dark or the system's, a colour theme,
which change live behind the choices, and the screen border's setup for a TV); then the languages
the user watches in (the audio language, the preferred subtitle language, then the anime's audio
and subtitles); then which titles show (specials, sexually suggestive and adult titles); then the
user starts. Back goes to the step before (from the first, it goes on as anywhere else, leaving
the app on Android), keeping what is chosen. Everything here stays in Settings. The screen keeps clear of the system bars. Focus moves to each
step's first choice once the user has given any input: before the first one, Chromium would draw
its focus ring unasked, while after a click or a tap it draws none (focus moved by a script
keeps the last input's way of showing it).
-->
<script lang="ts">
	import { Button, ThemeSwitch } from 'horizon-design';
	import ColourThemeSetting from '#lib/colour-themes/ColourThemeSetting.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getInput } from '#lib/input/input-controller.ts';
	import AnimeAudioSetting from '#lib/settings/AnimeAudioSetting.svelte';
	import AudioLanguageSetting from '#lib/settings/AudioLanguageSetting.svelte';
	import ContentSettings from '#lib/settings/ContentSettings.svelte';
	import ScreenBorderSetting from '#lib/settings/ScreenBorderSetting.svelte';
	import SubtitleLanguageSetting from '#lib/settings/SubtitleLanguageSetting.svelte';
	import { getScreenBorder } from './screen-border.svelte.ts';
	import Wordmark from './Wordmark.svelte';

	let { onstart }: { onstart: () => void } = $props();

	const id = $props.id();
	const input = getInput();
	const screenBorder = getScreenBorder();

	type Step = 'look' | 'languages' | 'content';

	/** The step before each one, where Back goes. */
	const PREVIOUS: Readonly<Record<Step, Step | undefined>> = {
		look: undefined,
		languages: 'look',
		content: 'languages'
	};

	/** The step shown. */
	let step = $state<Step>('look');

	const TITLES: Readonly<Record<Step, () => string>> = {
		look: m.welcome_title,
		languages: m.welcome_languages_title,
		content: m.welcome_content_title
	};
	const MESSAGES: Readonly<Record<Step, () => string>> = {
		look: m.welcome_message,
		languages: m.welcome_languages_message,
		content: m.welcome_content_message
	};

	/**
	 * Goes back to the step before, unless the screen-border setup is open over the screen (Back
	 * closes it first); whether it did.
	 */
	function goBack(): boolean {
		const previous = PREVIOUS[step];
		if (previous === undefined || screenBorder.setupOpen) return false;
		step = previous;
		return true;
	}

	/** Starts on the step's first choice, once it is drawn, after the user's first input. */
	function focusFirstChoice(content: HTMLElement): () => void {
		if (input.lastInput === undefined) return () => undefined;
		const frame = requestAnimationFrame(() => {
			content
				.querySelector<HTMLElement>('[role="radiogroup"] input, [role="switch"], button')
				?.focus();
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
	{@attach () => input.handle('back', goBack)}
	class="fixed inset-0 z-80 overflow-y-auto bg-background pt-[calc(env(safe-area-inset-top)+var(--screen-border-top))] pr-[calc(env(safe-area-inset-right)+var(--screen-border-right))] pb-[calc(env(safe-area-inset-bottom)+var(--screen-border-bottom))] pl-[calc(env(safe-area-inset-left)+var(--screen-border-left))]"
>
	{#key step}
		<div
			class="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center gap-8 px-6 py-12"
			{@attach focusFirstChoice}
		>
			<div class="flex flex-col gap-3">
				<Wordmark />
				<h1 id="{id}-title" class="text-3xl font-bold">{TITLES[step]()}</h1>
				<p id="{id}-message" class="text-lg text-fg-2">{MESSAGES[step]()}</p>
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
					<ScreenBorderSetting />
				</div>
				{@render next('languages')}
			{:else if step === 'languages'}
				<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
					<AudioLanguageSetting />
					<SubtitleLanguageSetting />
					<AnimeAudioSetting />
					<SubtitleLanguageSetting anime />
				</div>
				{@render next('content')}
			{:else}
				<ContentSettings />
				<Button variant="primary" size="lg" class="self-start" onclick={onstart}>
					{m.welcome_start()}
				</Button>
			{/if}
		</div>
	{/key}
</div>

{#snippet next(to: Step)}
	<Button
		variant="primary"
		size="lg"
		class="self-start"
		onclick={() => {
			step = to;
		}}
	>
		{m.welcome_next()}
	</Button>
{/snippet}
