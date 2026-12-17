<!--
@component
The player's playback settings (AGENTS.md, Player): the quality (every variant of the provider
playing that this device decodes, a choice keeping the position; then the qualities only other
providers offer, a choice switching to that provider: `quality-menu.ts`), the audio languages in
the order of their names (the stream playing's tracks, or for Vega its versions, the original,
Japanese, and the English dub, a choice also saved as the "Anime audio" setting; and the languages
only other providers play, a choice switching to that provider: `audio-menu.ts`), the provider (each one's answer, Vega's versions
as one, with the language it would play in when that isn't the one playing; another playable one
takes over from the same position), the playback speed for this video, and the keyboard shortcuts.
-->
<script lang="ts">
	import { Button, iconButtonVariants, RadioGroup, Sheet } from 'horizon-design';
	import SettingsIcon from '~icons/mingcute/settings-3-line';
	import { formatLanguage } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { providerMenu, shownProvider } from '#lib/streams/provider-versions.ts';
	import type { ProviderState } from '#lib/streams/stream-lookup.ts';
	import { PLAYBACK_SPEEDS, playbackSpeedOf } from './playback-speed.ts';
	import type { PlayerScreen } from './player-screen.svelte.ts';
	import ShortcutsDialog from './ShortcutsDialog.svelte';
	import { audioMenu, type AudioChoice } from './audio-menu.ts';
	import { qualityMenu, type QualityChoice } from './quality-menu.ts';
	import { changedLanguage, playingLanguage } from './playing-language.ts';

	let { screen, triggerClass }: { screen: PlayerScreen; triggerClass: string } = $props();

	const player = $derived(screen.player);
	const audio = $derived(
		audioMenu({
			providers: player.providers,
			stream: player.stream,
			versions: player.audioVersions,
			tracks: player.audioTracks,
			track: player.audioTrack,
			quality: player.quality,
			audio: player.audio,
			language: player.audioLanguage
		})
	);
	const quality = $derived(
		qualityMenu({
			providers: player.providers,
			stream: player.stream,
			qualities: player.qualities,
			quality: player.quality,
			tracks: player.audioTracks,
			track: player.audioTrack,
			audio: player.audio,
			language: player.audioLanguage
		})
	);
	const providers = $derived(providerMenu(player.providers, player.audio));
	const playingProvider = $derived.by(() => {
		const playing = player.providers.find(({ name }) => name === player.stream?.provider);
		return playing === undefined ? (player.stream?.provider ?? null) : shownProvider(playing);
	});
	const languagePlaying = $derived(
		player.stream === undefined
			? undefined
			: playingLanguage(player.stream, player.audioTracks, player.audioTrack, player.audioLanguage)
	);

	function providerLabel(provider: ProviderState): string {
		switch (provider.status) {
			case 'playable': {
				const language =
					provider.name === playingProvider || languagePlaying === undefined
						? undefined
						: changedLanguage(provider.stream, languagePlaying, player.audioLanguage);
				return language === undefined
					? provider.name
					: m.player_provider_audio({
							provider: provider.name,
							language: formatLanguage(language)
						});
			}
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

	function chooseQuality(choice: QualityChoice): void {
		switch (choice.kind) {
			case 'variant':
				player.setQuality(choice.variant);
				return;
			case 'provider':
				player.switchToQuality(choice.provider, choice.url);
				return;
			default: {
				const unhandled: never = choice;
				throw new Error(`Unhandled quality choice: ${String(unhandled)}`);
			}
		}
	}

	function chooseAudio(choice: AudioChoice): void {
		switch (choice.kind) {
			case 'track':
				player.setAudioTrack(choice.id, choice.language);
				return;
			case 'version':
				player.switchAudio(choice.audio);
				screen.settings.update({ animeAudio: choice.audio });
				return;
			case 'provider':
				player.switchToLanguage(choice.provider, choice.language);
				return;
			case 'current':
				return;
			default: {
				const unhandled: never = choice;
				throw new Error(`Unhandled audio choice: ${String(unhandled)}`);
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
		{#if quality.entries.length > 0}
			<RadioGroup
				label={m.player_quality_heading()}
				size="lg"
				value={quality.selected}
				items={quality.entries.map(({ value, label }) => ({ value, label }))}
				onValueChange={(details: { value: string | null }) => {
					const entry = quality.entries.find((each) => each.value === details.value);
					if (entry !== undefined) chooseQuality(entry.choice);
				}}
			/>
		{/if}
		{#if audio.entries.length > 0}
			<RadioGroup
				label={m.player_audio_heading()}
				size="lg"
				value={audio.selected}
				items={audio.entries.map(({ value, label }) => ({ value, label }))}
				onValueChange={(details: { value: string | null }) => {
					const entry = audio.entries.find((each) => each.value === details.value);
					if (entry !== undefined) chooseAudio(entry.choice);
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
