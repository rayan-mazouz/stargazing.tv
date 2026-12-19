<!--
@component
The settings that exist so far (AGENTS.md, What the interface shows): playback (autoplay next
episode, skipping intros and outros, the seek step, the anime audio, the audio language), subtitles (the preferred language, the
anime's, and the style), content (specials, softcore and adult titles), appearance (the app's language, the theme, the colour
theme, the visual effects, the screen border and its setup), watch together (the display name for rooms), backups
(`BackupSettings`), the library (clearing it, after a confirmation), and updates (the version,
"Install updates automatically", "Check for updates"). Each change applies at once and is saved
on the device. Every control is one a remote reaches and drives: switches, segmented controls,
sliders, radio groups, and `horizon-design` selects, whose list opens on `select`.
-->
<script lang="ts">
	import { AlertDialog, buttonVariants, SegmentGroup, ThemeSwitch } from 'horizon-design';
	import ColourThemeSetting from '#lib/colour-themes/ColourThemeSetting.svelte';
	import { getVisualEffects } from '#lib/effects/visual-effects.svelte.ts';
	import BackupSettings from '#lib/library/backup/BackupSettings.svelte';
	import AnimeAudioSetting from './AnimeAudioSetting.svelte';
	import AudioLanguageSetting from './AudioLanguageSetting.svelte';
	import ContentSettings from './ContentSettings.svelte';
	import LanguageSetting from './LanguageSetting.svelte';
	import ScreenBorderSetting from './ScreenBorderSetting.svelte';
	import SubtitleLanguageSetting from './SubtitleLanguageSetting.svelte';
	import SwitchSetting from './SwitchSetting.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import type { VisualEffectsChoice } from '#lib/library/settings.ts';
	import { SEEK_STEPS } from '#lib/player/seeking.ts';
	import SubtitleStyleSettings from '#lib/player/subtitles/SubtitleStyleSettings.svelte';
	import DisplayNameField from '#lib/together/DisplayNameField.svelte';
	import UpdateSettings from '#lib/updates/UpdateSettings.svelte';

	const settings = getSettings();
	const library = getLibrary();
	const visualEffects = getVisualEffects();

	const EFFECTS: readonly VisualEffectsChoice[] = ['automatic', 'full', 'reduced'];
	const EFFECT_LABELS: Readonly<Record<VisualEffectsChoice, () => string>> = {
		automatic: m.settings_effects_automatic,
		full: m.settings_effects_full,
		reduced: m.settings_effects_reduced
	};

	/** The display name as typed: saved once it is one. */
	let displayName = $state(settings.displayName ?? '');

	/** Says the library is cleared, once it is. */
	let libraryStatus = $state<string | undefined>();

	const effectsStatus = $derived.by(() => {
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

	<section class="flex flex-col gap-4" aria-labelledby="playback-heading">
		<h2 id="playback-heading" class="text-xl font-semibold">{m.settings_playback()}</h2>
		<div class="flex flex-col gap-1 rounded-xl border border-border bg-surface">
			<SwitchSetting
				label={m.settings_autoplay_next()}
				get={() => settings.player.autoplayNextEpisode}
				set={(value: boolean) => {
					settings.update({ autoplayNextEpisode: value });
				}}
			/>
			<SwitchSetting
				label={m.settings_skip_intros()}
				hint={m.settings_skip_intros_hint()}
				get={() => settings.player.skipIntros}
				set={(value: boolean) => {
					settings.update({ skipIntros: value });
				}}
			/>
			<SwitchSetting
				label={m.settings_skip_outros()}
				hint={m.settings_skip_outros_hint()}
				get={() => settings.player.skipOutros}
				set={(value: boolean) => {
					settings.update({ skipOutros: value });
				}}
			/>
			<div class="flex flex-wrap items-center justify-between gap-4 p-4">
				<span class="text-md font-medium">{m.settings_seek_step()}</span>
				<SegmentGroup
					aria-label={m.settings_seek_step()}
					size="lg"
					value={String(settings.player.seekStep)}
					items={SEEK_STEPS.map((step) => ({
						value: String(step),
						label: m.seconds_short({ seconds: String(step) })
					}))}
					onValueChange={(details) => {
						const step = SEEK_STEPS.find((each) => String(each) === details.value);
						if (step !== undefined) settings.update({ seekStep: step });
					}}
				/>
			</div>
			<div class="p-4">
				<AnimeAudioSetting />
			</div>
			<div class="p-4">
				<AudioLanguageSetting />
			</div>
		</div>
	</section>

	<section class="flex flex-col gap-4" aria-labelledby="subtitles-heading">
		<h2 id="subtitles-heading" class="text-xl font-semibold">{m.settings_subtitles()}</h2>
		<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
			<SubtitleLanguageSetting />
			<SubtitleLanguageSetting anime />
			<SubtitleStyleSettings />
		</div>
	</section>

	<section class="flex flex-col gap-4" aria-labelledby="content-heading">
		<h2 id="content-heading" class="text-xl font-semibold">{m.settings_content()}</h2>
		<ContentSettings />
	</section>

	<section class="flex flex-col gap-4" aria-labelledby="appearance-heading">
		<h2 id="appearance-heading" class="text-xl font-semibold">{m.settings_appearance()}</h2>
		<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
			<LanguageSetting />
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
			<ColourThemeSetting />
			<div class="flex flex-col gap-2">
				<div class="flex flex-wrap items-center justify-between gap-4">
					<span class="text-md font-medium">{m.settings_effects()}</span>
					<SegmentGroup
						aria-label={m.settings_effects()}
						size="lg"
						value={settings.visualEffects}
						items={EFFECTS.map((choice) => ({ value: choice, label: EFFECT_LABELS[choice]() }))}
						onValueChange={(details) => {
							const choice = EFFECTS.find((entry) => entry === details.value);
							if (choice !== undefined) settings.update({ visualEffects: choice });
						}}
					/>
				</div>
				{#if effectsStatus !== undefined}
					<p class="text-sm text-muted" role="status">{effectsStatus}</p>
				{/if}
			</div>
			<ScreenBorderSetting />
		</div>
	</section>

	<section class="flex flex-col gap-4" aria-labelledby="together-heading">
		<h2 id="together-heading" class="text-xl font-semibold">{m.settings_together()}</h2>
		<div class="rounded-xl border border-border bg-surface p-4">
			<div class="max-w-md">
				<DisplayNameField bind:value={displayName} />
			</div>
		</div>
	</section>

	<BackupSettings />

	<section class="flex flex-col gap-4" aria-labelledby="library-heading">
		<h2 id="library-heading" class="text-xl font-semibold">{m.settings_library()}</h2>
		<div class="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
			<AlertDialog
				title={m.settings_clear_library_title()}
				description={m.settings_clear_library_description()}
				cancelLabel={m.action_cancel()}
				actionLabel={m.settings_clear_library_action()}
				triggerClass={buttonVariants({ variant: 'danger', size: 'lg', className: 'self-start' })}
				onAction={() => {
					library.clear();
					libraryStatus = m.settings_library_cleared();
				}}
			>
				{#snippet trigger()}{m.settings_clear_library()}{/snippet}
			</AlertDialog>
			<p role="status" class="text-sm text-fg-2 empty:hidden">{libraryStatus}</p>
		</div>
	</section>

	<UpdateSettings />
</div>
