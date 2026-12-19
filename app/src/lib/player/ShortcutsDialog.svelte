<!--
@component
The player's keyboard shortcuts, listed (AGENTS.md, Player). The arrows act from the picture:
on a control they move between the controls (the volume among them).
-->
<script lang="ts">
	import { Dialog, Kbd } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	// Derived: the keys' names follow the interface's language.
	const shortcuts: readonly { readonly keys: readonly string[]; readonly label: () => string }[] =
		$derived([
			{ keys: [m.key_space(), 'K'], label: m.player_play_pause },
			{ keys: ['←', '→'], label: m.player_shortcut_seek },
			{ keys: ['↑', '↓', m.key_enter()], label: m.player_shortcut_controls },
			{ keys: ['F'], label: m.player_fullscreen },
			{ keys: ['M'], label: m.player_mute },
			{ keys: ['C'], label: m.player_subtitles },
			{ keys: ['N'], label: m.player_next_episode },
			{ keys: ['P'], label: m.player_picture_in_picture },
			{ keys: ['<', '>'], label: m.player_shortcut_speed }
		]);
</script>

<Dialog title={m.player_shortcuts()} closeLabel={m.action_close()} bind:open>
	<dl class="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3">
		{#each shortcuts as shortcut (shortcut.keys.join())}
			<dt class="flex gap-1">
				{#each shortcut.keys as key (key)}<Kbd>{key}</Kbd>{/each}
			</dt>
			<dd class="text-md">{shortcut.label()}</dd>
		{/each}
	</dl>
</Dialog>
