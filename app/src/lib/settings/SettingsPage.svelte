<!--
@component
The settings that exist so far (AGENTS.md, What the interface shows): content (specials, adult
and softcore titles), and appearance (the theme, the visual effects). Each change applies at once
and is saved on the device. Playback, subtitles, the screen border, the display name, backups,
clearing the library and updates arrive with the milestones that build them.
-->
<script lang="ts">
	import { SegmentGroup, Switch, ThemeSwitch } from 'horizon-design';
	import { getVisualEffects } from '#lib/effects/visual-effects.svelte.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import type { VisualEffectsChoice } from '#lib/library/settings.ts';

	const settings = getSettings();
	const visualEffects = getVisualEffects();

	const EFFECTS: readonly VisualEffectsChoice[] = ['automatic', 'full', 'reduced'];
	const EFFECT_LABELS: Readonly<Record<VisualEffectsChoice, () => string>> = {
		automatic: m.settings_effects_automatic,
		full: m.settings_effects_full,
		reduced: m.settings_effects_reduced
	};

	const effectsHint = $derived.by(() => {
		if (settings.visualEffects !== 'automatic') return undefined;
		return visualEffects.reduced
			? m.settings_effects_automatic_reduced()
			: m.settings_effects_automatic_full();
	});
</script>

<svelte:head>
	<title>{m.page_title({ page: m.navigation_settings() })}</title>
</svelte:head>

<div class="mx-auto flex max-w-3xl flex-col gap-10 px-4 py-8 sm:px-8">
	<h1 class="text-3xl font-bold">{m.navigation_settings()}</h1>

	<section class="flex flex-col gap-4" aria-labelledby="content-heading">
		<h2 id="content-heading" class="text-xl font-semibold">{m.settings_content()}</h2>
		<div class="flex flex-col gap-1 rounded-xl border border-border bg-surface">
			{@render setting(
				m.settings_show_specials(),
				m.settings_show_specials_hint(),
				() => settings.showSpecials,
				(value) => {
					settings.update({ showSpecials: value });
				}
			)}
			{@render setting(
				m.settings_show_adult(),
				m.settings_show_adult_hint(),
				() => settings.showAdult,
				(value) => {
					settings.update({ showAdult: value });
				}
			)}
			{@render setting(
				m.settings_show_softcore(),
				m.settings_show_softcore_hint(),
				() => settings.showSoftcore,
				(value) => {
					settings.update({ showSoftcore: value });
				}
			)}
		</div>
	</section>

	<section class="flex flex-col gap-4" aria-labelledby="appearance-heading">
		<h2 id="appearance-heading" class="text-xl font-semibold">{m.settings_appearance()}</h2>
		<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
			<div class="flex flex-wrap items-center justify-between gap-4">
				<span class="text-md font-medium" id="theme-label">{m.settings_theme()}</span>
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
			<div class="flex flex-col gap-2">
				<div class="flex flex-wrap items-center justify-between gap-4">
					<span class="text-md font-medium">{m.settings_effects()}</span>
					<SegmentGroup
						aria-label={m.settings_effects()}
						orientation="horizontal"
						size="lg"
						value={settings.visualEffects}
						items={EFFECTS.map((choice) => ({ value: choice, label: EFFECT_LABELS[choice]() }))}
						onValueChange={(details) => {
							const choice = EFFECTS.find((entry) => entry === details.value);
							if (choice !== undefined) settings.update({ visualEffects: choice });
						}}
					/>
				</div>
				<p class="text-sm text-muted">{m.settings_effects_hint()}</p>
				{#if effectsHint !== undefined}
					<p class="text-sm text-fg-2" role="status">{effectsHint}</p>
				{/if}
			</div>
		</div>
	</section>
</div>

{#snippet setting(label: string, hint: string, get: () => boolean, set: (value: boolean) => void)}
	<Switch size="lg" class="flex-row-reverse justify-between gap-6 p-4" bind:checked={get, set}>
		<span class="flex flex-col gap-1">
			<span class="text-md font-medium">{label}</span>
			<span class="text-sm text-muted">{hint}</span>
		</span>
	</Switch>
{/snippet}
