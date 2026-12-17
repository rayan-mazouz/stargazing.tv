<!--
@component
The "Anime audio" setting, in Settings > Playback and on the welcome screen: the language Vega's
anime play in when both of its versions play (the original, Japanese, by default).
-->
<script lang="ts">
	import { SegmentGroup } from 'horizon-design';
	import { formatLanguage } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { STREAM_AUDIO_LANGUAGES, STREAM_AUDIOS } from '#lib/streams/stream-audio.ts';

	const settings = getSettings();
</script>

<div class="flex flex-wrap items-center justify-between gap-4">
	<div class="flex flex-col gap-1">
		<span class="text-md font-medium">{m.settings_anime_audio()}</span>
		<span class="text-sm text-muted">{m.settings_anime_audio_hint()}</span>
	</div>
	<SegmentGroup
		aria-label={m.settings_anime_audio()}
		size="lg"
		value={settings.player.animeAudio}
		items={STREAM_AUDIOS.map((audio) => ({
			value: audio,
			label: formatLanguage(STREAM_AUDIO_LANGUAGES[audio])
		}))}
		onValueChange={(details) => {
			const audio = STREAM_AUDIOS.find((each) => each === details.value);
			if (audio !== undefined) settings.update({ animeAudio: audio });
		}}
	/>
</div>
