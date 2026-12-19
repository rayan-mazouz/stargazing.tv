<!--
@component
The "Audio language" setting, in Settings > Playback and on the welcome screen: the language a
stream plays first, in the player and in downloads (English by default, the owner's decision): a
provider dubbing in it plays first, and a stream carrying it starts on it. Anime follow "Anime
audio" instead.
-->
<script lang="ts">
	import { Select } from 'horizon-design';
	import { formatLanguage } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { AUDIO_LANGUAGES } from '#lib/streams/stream-audio.ts';

	const settings = getSettings();

	// Derived: the names, and their order, follow the app's language.
	const items = $derived(
		AUDIO_LANGUAGES.map((code) => ({ value: code, label: formatLanguage(code) })).sort(
			(first, second) => first.label.localeCompare(second.label, settings.language)
		)
	);
</script>

<div class="flex flex-col gap-1">
	<Select
		class="sm:max-w-xs"
		size="lg"
		label={m.settings_audio_language()}
		{items}
		value={[settings.player.audioLanguage]}
		onValueChange={(details) => {
			const language = AUDIO_LANGUAGES.find((each) => each === details.value[0]);
			if (language !== undefined) settings.update({ audioLanguage: language });
		}}
	/>
	<span class="text-sm text-muted">{m.settings_audio_language_hint()}</span>
</div>
