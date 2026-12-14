<!--
@component
The player's playback settings (AGENTS.md, Player): the quality (every variant of the provider
playing that this device decodes; a choice keeps the position), the audio track when there are
several (for Vega, its versions: the original, Japanese, and the English dub, separate streams, a
choice also saved as the "Anime audio" setting), the provider (each one's answer, Vega's versions
as one; another playable one takes over from the same position), the playback speed for this
video, and the keyboard shortcuts.
-->
<script lang="ts">
	import { Button, iconButtonVariants, RadioGroup, Sheet } from 'horizon-design';
	import SettingsIcon from '~icons/mingcute/settings-3-line';
	import { formatLanguage } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { providerMenu, shownProvider } from '#lib/streams/provider-versions.ts';
	import { STREAM_AUDIO_LANGUAGES, STREAM_AUDIOS } from '#lib/streams/stream-audio.ts';
	import type { ProviderState } from '#lib/streams/stream-lookup.ts';
	import { PLAYBACK_SPEEDS, playbackSpeedOf } from './playback-speed.ts';
	import type { PlayerScreen } from './player-screen.svelte.ts';
	import ShortcutsDialog from './ShortcutsDialog.svelte';
	import { audioTrackLabels, qualityLabel } from './track-labels.ts';

	let { screen, triggerClass }: { screen: PlayerScreen; triggerClass: string } = $props();

	const player = $derived(screen.player);
	const audioLabels = $derived(audioTrackLabels(player.audioTracks));
	const providers = $derived(providerMenu(player.providers, player.audio));
	const playingProvider = $derived.by(() => {
		const playing = player.providers.find(({ name }) => name === player.stream?.provider);
		return playing === undefined ? (player.stream?.provider ?? null) : shownProvider(playing);
	});

	function providerLabel(provider: ProviderState): string {
		switch (provider.status) {
			case 'playable':
				return provider.name;
			case 'pending':
				return m.player_provider_pending({ provider: provider.name });
			case 'undecodable':
				return m.player_provider_undecodable({ provider: provider.name });
			case 'unreleased':
				return m.player_provider_unreleased({ provider: provider.name });
			case 'notFound':
			case 'failed':
			case 'blocked':
			case 'outdated':
				return m.player_provider_none({ provider: provider.name });
			default: {
				const unhandled: never = provider;
				return String(unhandled);
			}
		}
	}

	function speedLabel(speed: number): string {
		return speed === 1 ? m.player_speed_normal() : m.player_speed({ speed: String(speed) });
	}

	let shortcutsOpen = $state(false);
</script>

<Sheet
	title={m.player_settings()}
	closeLabel={m.action_close()}
	triggerLabel={m.player_settings()}
	triggerClass={iconButtonVariants({ variant: 'ghost', size: 'md', className: triggerClass })}
	side="right"
	frosted
	open={screen.panel === 'settings'}
	onOpenChange={(details: { open: boolean }) => {
		screen.panel = details.open ? 'settings' : undefined;
	}}
>
	{#snippet triggerIcon()}<SettingsIcon />{/snippet}
	<div class="flex flex-col gap-6">
		{#if player.qualities.length > 0}
			<RadioGroup
				label={m.player_quality_heading()}
				size="lg"
				value={player.quality?.url ?? null}
				items={player.qualities.map((variant) => ({
					value: variant.url,
					label: qualityLabel(variant, player.qualities)
				}))}
				onValueChange={(details: { value: string | null }) => {
					const variant = player.qualities.find((each) => each.url === details.value);
					if (variant !== undefined) player.setQuality(variant);
				}}
			/>
		{/if}
		{#if player.audioVersions.length > 1}
			<RadioGroup
				label={m.player_audio_heading()}
				size="lg"
				value={player.stream?.audio ?? null}
				items={player.audioVersions.flatMap(({ audio }) =>
					audio === undefined
						? []
						: [{ value: audio, label: formatLanguage(STREAM_AUDIO_LANGUAGES[audio]) }]
				)}
				onValueChange={(details: { value: string | null }) => {
					const audio = STREAM_AUDIOS.find((each) => each === details.value);
					if (audio === undefined) return;
					player.switchAudio(audio);
					screen.settings.update({ animeAudio: audio });
				}}
			/>
		{:else if player.audioTracks.length > 1}
			<RadioGroup
				label={m.player_audio_heading()}
				size="lg"
				value={player.audioTrack === undefined ? null : String(player.audioTrack)}
				items={player.audioTracks.map((track) => ({
					value: String(track.id),
					label: audioLabels.get(track.id) ?? ''
				}))}
				onValueChange={(details: { value: string | null }) => {
					const track = player.audioTracks.find((each) => String(each.id) === details.value);
					if (track !== undefined) player.setAudioTrack(track.id);
				}}
			/>
		{/if}
		{#if providers.length > 0}
			<RadioGroup
				label={m.player_provider_heading()}
				size="lg"
				value={playingProvider}
				items={providers.map((provider) => ({
					value: provider.name,
					label: providerLabel(provider),
					disabled: provider.status !== 'playable'
				}))}
				onValueChange={(details: { value: string | null }) => {
					if (details.value !== null) player.switchProvider(details.value);
				}}
			/>
		{/if}
		<RadioGroup
			label={m.player_speed_heading()}
			size="lg"
			value={String(player.speed)}
			items={PLAYBACK_SPEEDS.map((speed) => ({ value: String(speed), label: speedLabel(speed) }))}
			onValueChange={(details: { value: string | null }) => {
				const speed = playbackSpeedOf(Number(details.value));
				if (speed !== undefined) player.setSpeed(speed);
			}}
		/>
		<Button
			variant="tint"
			size="lg"
			class="self-start"
			onclick={() => {
				shortcutsOpen = true;
			}}
		>
			{m.player_shortcuts()}
		</Button>
	</div>
</Sheet>

<ShortcutsDialog bind:open={shortcutsOpen} />
