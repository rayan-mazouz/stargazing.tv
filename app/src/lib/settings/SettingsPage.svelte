<!--
@component
The settings that exist so far (AGENTS.md, What the interface shows): playback (autoplay next
episode, skipping intros and outros, the seek step), subtitles (the preferred language and the
style), content (specials, adult and softcore titles), appearance (the theme, the visual
effects, the screen border and its setup), watch together (the display name for rooms), backups
(`BackupSettings`), the library (clearing it, after a confirmation), and updates (the version,
"Install updates automatically", "Check for updates"). Each change applies at once and is saved
on the device.
-->
<script lang="ts">
	import {
		AlertDialog,
		Button,
		buttonVariants,
		NativeSelect,
		SegmentGroup,
		Slider,
		Switch,
		ThemeSwitch
	} from 'horizon-design';
	import { getVisualEffects } from '#lib/effects/visual-effects.svelte.ts';
	import BackupSettings from '#lib/library/backup/BackupSettings.svelte';
	import { formatLanguage, formatPercent } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { MAXIMUM_SCREEN_BORDER, type VisualEffectsChoice } from '#lib/library/settings.ts';
	import { FOCUS_GROUP, WHOLE_AREA } from '#lib/input/spatial-navigation.ts';
	import { SEEK_STEPS } from '#lib/player/seeking.ts';
	import { SUBTITLE_LANGUAGES } from '#lib/player/subtitles/subtitle-style.ts';
	import SubtitleStyleSettings from '#lib/player/subtitles/SubtitleStyleSettings.svelte';
	import { getScreenBorder } from '#lib/shell/screen-border.svelte.ts';
	import DisplayNameField from '#lib/together/DisplayNameField.svelte';
	import UpdateSettings from '#lib/updates/UpdateSettings.svelte';

	const settings = getSettings();
	const library = getLibrary();
	const visualEffects = getVisualEffects();
	const screenBorder = getScreenBorder();

	const EFFECTS: readonly VisualEffectsChoice[] = ['automatic', 'full', 'reduced'];
	const EFFECT_LABELS: Readonly<Record<VisualEffectsChoice, () => string>> = {
		automatic: m.settings_effects_automatic,
		full: m.settings_effects_full,
		reduced: m.settings_effects_reduced
	};

	const languages = SUBTITLE_LANGUAGES.map((code) => ({ code, name: formatLanguage(code) })).sort(
		(first, second) => first.name.localeCompare(second.name)
	);

	/** The display name as typed: saved once it is one. */
	let displayName = $state(settings.displayName ?? '');

	/** Says the library is cleared, once it is. */
	let libraryStatus = $state<string | undefined>();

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

	<section class="flex flex-col gap-4" aria-labelledby="playback-heading">
		<h2 id="playback-heading" class="text-xl font-semibold">{m.settings_playback()}</h2>
		<div class="flex flex-col gap-1 rounded-xl border border-border bg-surface">
			{@render setting(
				m.settings_autoplay_next(),
				m.settings_autoplay_next_hint(),
				() => settings.player.autoplayNextEpisode,
				(value) => {
					settings.update({ autoplayNextEpisode: value });
				}
			)}
			{@render setting(
				m.settings_skip_intros(),
				m.settings_skip_intros_hint(),
				() => settings.player.skipIntros,
				(value) => {
					settings.update({ skipIntros: value });
				}
			)}
			{@render setting(
				m.settings_skip_outros(),
				m.settings_skip_outros_hint(),
				() => settings.player.skipOutros,
				(value) => {
					settings.update({ skipOutros: value });
				}
			)}
			<div class="flex flex-wrap items-center justify-between gap-4 p-4">
				<span class="flex flex-col gap-1">
					<span class="text-md font-medium">{m.settings_seek_step()}</span>
					<span class="text-sm text-muted">{m.settings_seek_step_hint()}</span>
				</span>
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
		</div>
	</section>

	<section class="flex flex-col gap-4" aria-labelledby="subtitles-heading">
		<h2 id="subtitles-heading" class="text-xl font-semibold">{m.settings_subtitles()}</h2>
		<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
			<label class="flex flex-col gap-1">
				<span class="text-md font-medium">{m.settings_subtitle_language()}</span>
				<span class="text-sm text-muted">{m.settings_subtitle_language_hint()}</span>
				<NativeSelect
					size="lg"
					class="mt-1 sm:max-w-xs"
					value={settings.subtitles.subtitleLanguage ?? ''}
					onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
						const code = event.currentTarget.value;
						settings.update({
							subtitleLanguage: SUBTITLE_LANGUAGES.find((each) => each === code)
						});
					}}
				>
					<option value="">{m.subtitles_off()}</option>
					{#each languages as language (language.code)}
						<option value={language.code}>{language.name}</option>
					{/each}
				</NativeSelect>
			</label>
			<SubtitleStyleSettings />
		</div>
	</section>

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
			<div class="flex flex-col gap-3">
				<Slider
					{...WHOLE_AREA}
					class={FOCUS_GROUP}
					label={m.settings_screen_border()}
					min={0}
					max={MAXIMUM_SCREEN_BORDER}
					step={1}
					value={[settings.screenBorder]}
					getAriaValueText={(details: { value: number }) => formatPercent(details.value)}
					onValueChange={(details) => {
						settings.setScreenBorder(details.value[0] ?? 0);
					}}
				>
					<span class="self-end text-sm text-muted tabular-nums">
						{formatPercent(settings.screenBorder)}
					</span>
				</Slider>
				<p class="text-sm text-muted">{m.settings_screen_border_hint()}</p>
				<Button
					variant="tint"
					size="lg"
					class="self-start"
					onclick={() => {
						screenBorder.openSetup();
					}}
				>
					{m.settings_screen_border_setup()}
				</Button>
			</div>
		</div>
	</section>

	<section class="flex max-w-md flex-col gap-4" aria-labelledby="together-heading">
		<h2 id="together-heading" class="text-xl font-semibold">{m.settings_together()}</h2>
		<DisplayNameField bind:value={displayName} />
	</section>

	<BackupSettings />

	<section class="flex flex-col gap-4" aria-labelledby="library-heading">
		<h2 id="library-heading" class="text-xl font-semibold">{m.settings_library()}</h2>
		<div class="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
			<span class="flex flex-col gap-1">
				<span class="text-md font-medium">{m.settings_clear_library()}</span>
				<span class="text-sm text-muted">{m.settings_clear_library_hint()}</span>
			</span>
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

{#snippet setting(label: string, hint: string, get: () => boolean, set: (value: boolean) => void)}
	<Switch size="lg" class="flex-row-reverse justify-between gap-6 p-4" bind:checked={get, set}>
		<span class="flex flex-col gap-1">
			<span class="text-md font-medium">{label}</span>
			<span class="text-sm text-muted">{hint}</span>
		</span>
	</Switch>
{/snippet}
