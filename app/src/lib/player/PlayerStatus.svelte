<!--
@component
The player's state over the picture: loading the movie or episode a watch-together room switched
it to (and why it can't, with "Try again" where trying again may help), looking for another
stream or loading while the video waits for data once a frame has shown (before, the loading
screen of `PlayerHost` says it), why nothing plays
(with "Try again" where trying again may help, and the way back to the title), and the notice that
another provider took over.
-->
<script lang="ts">
	import { Button, buttonVariants, Spinner } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { catalogErrorMessage } from '#lib/shell/catalog-error-message.ts';
	import { titleHref } from '#lib/title/title-links.ts';
	import { streamsErrorMessage, type PlayerScreen } from './player-screen.svelte.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	const player = $derived(screen.player);
	const switching = $derived(screen.nowPlaying.switching);
	const error = $derived(player.error);
	/** Trying again can't help a title that isn't out, isn't found, or doesn't decode here. */
	const retryable = $derived(
		error !== undefined && !['notAired', 'notFound', 'unsupported'].includes(error.kind)
	);
</script>

{#if switching?.error !== undefined}
	<div
		class="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-sunken/80 p-6 text-center"
	>
		<p role="alert" class="max-w-md text-lg font-medium text-fg">
			{m.together_room_media_failed()}
		</p>
		<p class="max-w-md text-md text-fg-2">{catalogErrorMessage(switching.error)}</p>
		<!-- A movie or episode that isn't found won't be: the room changing it tries again. -->
		{#if switching.error.kind !== 'notFound'}
			<Button
				variant="primary"
				size="lg"
				onclick={() => {
					screen.nowPlaying.retry();
				}}
			>
				{m.action_retry()}
			</Button>
		{/if}
	</div>
{:else if switching !== undefined}
	<!-- Announced by the live region below. -->
	<div
		aria-hidden="true"
		class="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 p-4 text-lg text-on-art"
	>
		<Spinner size="xl" />
		<span>{m.together_room_media_loading()}</span>
	</div>
{:else if player.status === 'loading' && player.pictureShown}
	<div
		class="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center"
	>
		<Spinner size="xl" label={m.player_looking()} class="text-lg text-on-art" />
	</div>
{:else if player.status === 'failed' && error !== undefined}
	<div
		class="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-sunken/80 p-6 text-center"
	>
		<p class="max-w-md text-lg font-medium text-fg">{streamsErrorMessage(error)}</p>
		<div class="flex flex-wrap justify-center gap-3">
			{#if retryable}
				<Button
					variant="primary"
					size="lg"
					onclick={() => {
						screen.nowPlaying.retry();
					}}
				>
					{m.action_retry()}
				</Button>
			{/if}
			{#if screen.item !== undefined}
				<a
					href={titleHref(screen.item.title.kind, screen.item.title.id)}
					class={buttonVariants({ variant: 'tint', size: 'lg' })}
				>
					{m.player_back_to_title({ title: screen.item.title.name })}
				</a>
			{/if}
		</div>
	</div>
{:else if player.status === 'playing' && player.buffering && player.pictureShown}
	<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
		<Spinner size="xl" aria-label={m.player_buffering()} class="text-on-art" />
	</div>
{/if}

<!-- Always there while the view is, so the switch's loading is announced as it starts. -->
<p role="status" class="sr-only">
	{switching !== undefined && switching.error === undefined ? m.together_room_media_loading() : ''}
</p>

{#if screen.notice !== undefined}
	<p
		class="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 rounded-full bg-art-scrim px-4 py-2 text-md text-on-art"
	>
		{m.player_notice_fallback({ provider: screen.notice.provider })}
	</p>
{/if}
