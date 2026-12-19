/**
 * Tests of the player's interface state: the room's panel closes when the room goes away, which
 * gives the player its keys back.
 * @module
 */

import { describe, expect, it, vi } from 'vitest';
import { rulesOn } from '#lib/catalog/fixtures/values.ts';
import { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { failure } from '#lib/result.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import { fakeServices } from './fixtures/fake-player.ts';
import { NowPlaying } from './now-playing.svelte.ts';
import { WatchChoices } from './watch-choice.ts';
import { PlayerScreen } from './player-screen.svelte.ts';
import { PlayerState } from './player-state.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

/** The player's interface, in a room. */
async function screen(): Promise<PlayerScreen> {
	const fake = fakeServices([playable('Light', 1080)]);
	const player = new PlayerState(() => Promise.resolve(fake.services));
	const nowPlaying = new NowPlaying(
		player,
		() => new Promise(() => undefined),
		() => undefined,
		new WatchChoices(),
		() => rulesOn('2026-12-09')
	);
	const settings = await SettingsState.open(failure({ kind: 'unavailable' }), []);
	return new PlayerScreen(player, nowPlaying, settings, () => true);
}

describe('PlayerScreen', () => {
	it("closes the room's panel when the room goes away", async () => {
		const playerScreen = await screen();
		playerScreen.panel = 'room';
		playerScreen.roomGone();
		expect(playerScreen.panel).toBeUndefined();
	});

	it('leaves another panel open when the room goes away', async () => {
		const playerScreen = await screen();
		playerScreen.panel = 'settings';
		playerScreen.roomGone();
		expect(playerScreen.panel).toBe('settings');
	});
});
