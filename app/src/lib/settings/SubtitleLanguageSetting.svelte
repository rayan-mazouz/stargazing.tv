<!--
@component
The preferred subtitle language, in Settings > Subtitles and on the welcome screen: the language
whose subtitles show on their own when a video starts, or none (AGENTS.md, Player, Subtitles).
-->
<script lang="ts">
	import { Select } from 'horizon-design';
	import { formatLanguage } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { SUBTITLE_LANGUAGES } from '#lib/player/subtitles/subtitle-style.ts';

	const settings = getSettings();

	/** The value for no subtitles, which no language code takes. */
	const NO_LANGUAGE = 'off';

	const items = [
		{ value: NO_LANGUAGE, label: m.subtitles_off() },
		...SUBTITLE_LANGUAGES.map((code) => ({ value: code, label: formatLanguage(code) })).sort(
			(first, second) => first.label.localeCompare(second.label)
		)
	];
</script>

<Select
	class="sm:max-w-xs"
	size="lg"
	label={m.settings_subtitle_language()}
	{items}
	value={[settings.subtitles.subtitleLanguage ?? NO_LANGUAGE]}
	onValueChange={(details) => {
		const code = details.value[0];
		settings.update({ subtitleLanguage: SUBTITLE_LANGUAGES.find((each) => each === code) });
	}}
/>
