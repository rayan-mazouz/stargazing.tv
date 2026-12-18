<!--
@component
The content settings, in Settings > Content and on the welcome screen: whether specials, sexually
suggestive titles and adult titles show (AGENTS.md, Data: TMDB).
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import SwitchSetting from './SwitchSetting.svelte';

	const settings = getSettings();
</script>

<div class="flex flex-col gap-1 rounded-xl border border-border bg-surface">
	<SwitchSetting
		label={m.settings_show_specials()}
		get={() => settings.showSpecials}
		set={(value: boolean) => {
			settings.update({ showSpecials: value });
		}}
	/>
	<SwitchSetting
		label={m.settings_show_softcore()}
		get={() => settings.showSoftcore}
		set={(value: boolean) => {
			settings.update({ showSoftcore: value });
		}}
	/>
	<SwitchSetting
		label={m.settings_show_adult()}
		get={() => settings.showAdult}
		set={(value: boolean) => {
			settings.update({ showAdult: value });
		}}
	/>
</div>
