/**
 * Tests of what the player holds open across pages: an episode loading for picture-in-picture
 * keeps loading while the user browses, and only reaching a player's page cancels it; a video
 * opens where its saved progress stopped.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import { tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import type { Episode } from '#lib/catalog/season.ts';
import { success } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import { FakeVideo, fakeServices, settle } from './fixtures/fake-player.ts';
import { NowPlaying } from './now-playing.svelte.ts';
import { PlayerState } from './player-state.svelte.ts';
import type { WatchItem } from './watch-item.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const seriesId = tmdbId(1396);

function episode(number: number): Episode {
	return {
		seriesId,
		seasonNumber: v.parse(seasonNumberSchema, 1),
		episodeNumber: v.parse(episodeNumberSchema, number),
		name: `Episode ${String(number)}`
	};
}

function watchItem(of: Episode): WatchItem {
	return {
		media: {
			kind: 'episode',
			seriesId,
			season: of.seasonNumber,
			episode: of.episodeNumber
		},
		title: { kind: 'tv', id: seriesId, name: 'Breaking Bad' },
		episode: of,
		runtime: seconds(2820),
		seasonEpisodes: [episode(1), episode(2)]
	};
}

/**
 * The player playing episode 1 in picture-in-picture while another page shows, and episode 2
 * loading for it: `finishLoading` hands the loader's result over.
 */
async function loadingInPictureInPicture() {
	const fake = fakeServices([playable('Light', 1080)]);
	const player = new PlayerState(() => Promise.resolve(fake.services));
	const video = new FakeVideo();
	player.attach(video);
	let finishLoading: (result: CatalogResult<WatchItem>) => void = () => undefined;
	const nowPlaying = new NowPlaying(
		player,
		() =>
			new Promise((resolve) => {
				finishLoading = resolve;
			}),
		() => undefined
	);
	nowPlaying.navigated(watchItem(episode(1)));
	await settle();
	video.dispatchEvent(new Event('enterpictureinpicture'));
	nowPlaying.navigated(undefined);
	nowPlaying.playEpisode(episode(2));
	return {
		player,
		nowPlaying,
		finishLoading: (result: CatalogResult<WatchItem>) => {
			finishLoading(result);
			return settle();
		}
	};
}

describe('NowPlaying', () => {
	it('opens the episode loading for picture-in-picture after the user browsed elsewhere', async () => {
		const { player, nowPlaying, finishLoading } = await loadingInPictureInPicture();
		nowPlaying.navigated(undefined);
		await finishLoading(success(watchItem(episode(2))));
		expect(nowPlaying.item?.episode?.episodeNumber).toBe(2);
		expect(player.media).toEqual(watchItem(episode(2)).media);
	});

	it('drops the episode loading for picture-in-picture once a player’s page shows', async () => {
		const { player, nowPlaying, finishLoading } = await loadingInPictureInPicture();
		nowPlaying.navigated(watchItem(episode(1)));
		await finishLoading(success(watchItem(episode(2))));
		expect(nowPlaying.item?.episode?.episodeNumber).toBe(1);
		expect(player.media).toEqual(watchItem(episode(1)).media);
	});

	it('opens a video a few seconds before where its saved progress stopped', async () => {
		const fake = fakeServices([playable('Light', 1080)]);
		const player = new PlayerState(() => Promise.resolve(fake.services));
		player.attach(new FakeVideo());
		const nowPlaying = new NowPlaying(
			player,
			() => new Promise(() => undefined),
			(media) => (media.kind === 'episode' && media.episode === 2 ? seconds(600) : undefined)
		);

		nowPlaying.navigated(watchItem(episode(2)));
		await settle();
		expect(fake.engines[0]?.position).toBe(595);
		expect(nowPlaying.startPosition).toBe(595);

		nowPlaying.navigated(watchItem(episode(1)));
		await settle();
		expect(fake.engines[1]?.position).toBe(0);
		expect(nowPlaying.startPosition).toBeUndefined();
	});
});
