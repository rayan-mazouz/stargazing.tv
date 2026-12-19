<!--
@component
A subtitle language setting, in Settings > Subtitles and on the welcome screen: the language whose
subtitles show on their own when a video starts, or none (AGENTS.md, Player, Subtitles). `anime`
makes it the "Anime subtitles" setting, for the videos Vega (the anime provider) has a stream of,
instead of the preferred language for the others.
-->
<script lang="ts">
	import { Select } from 'horizon-design';
	import { formatLanguage } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { SUBTITLE_LANGUAGES } from '#lib/player/subtitles/subtitle-style.ts';

	let { anime = false }: { anime?: boolean } = $props();

	const settings = getSettings();

	/** The value for no subtitles, which no language code takes. */
	const NO_LANGUAGE = 'off';

	// Derived: the names, and their order, follow the app's language.
	const items = $derived([
		{ value: NO_LANGUAGE, label: m.subtitles_off() },
		...SUBTITLE_LANGUAGES.map((code) => ({ value: code, label: formatLanguage(code) })).sort(
			(first, second) => first.label.localeCompare(second.label, settings.language)
		)
	]);

	const language = $derived(
		anime ? settings.subtitles.animeSubtitleLanguage : settings.subtitles.subtitleLanguage
	);
</script>

<Select
	class="sm:max-w-xs"
	size="lg"
	label={anime ? m.settings_anime_subtitles() : m.settings_subtitle_language()}
	{items}
	value={[language ?? NO_LANGUAGE]}
	onValueChange={(details) => {
		const code = details.value[0];
		const chosen = SUBTITLE_LANGUAGES.find((each) => each === code);
		settings.update(anime ? { animeSubtitleLanguage: chosen } : { subtitleLanguage: chosen });
	}}
/>
