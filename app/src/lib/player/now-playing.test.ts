/**
 * Tests of what the player holds open across pages: an episode loading for picture-in-picture
 * keeps loading while the user browses, and only reaching a player's page cancels it; a video
 * opens where its saved progress stopped; a room's movie or episode replaces the one open at
 * once, in place in picture-in-picture, its page following on the player's page, and one that
 * can't load says so until it is tried again, never going back to the one before; the room going
 * away mid-switch, or while the page of its switch is on its way, closes the player, its page
 * giving way to the title's (or to the home page, when that title is hidden from the user), its
 * picture-in-picture window closing, unless the user left the player's page before the switch's
 * page arrived; and so does the room going away while the player holds a movie or episode the
 * user browsing on their own doesn't see, judged with the rules of then; a page only the room
 * could load that arrives once it went away never opens. The player's own page changes wait for
 * the user's navigation under way, whose page decides, and are made once it is cancelled.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import type { CatalogResult } from '#lib/catalog/catalog-error.ts';
import type { CatalogRules } from '#lib/catalog/content-rules.ts';
import { date, rulesOn, tmdbId } from '#lib/catalog/fixtures/values.ts';
import { episodeNumberSchema, seasonNumberSchema } from '#lib/catalog/ids.ts';
import type { Episode } from '#lib/catalog/season.ts';
import { failure, success } from '#lib/result.ts';
import { seconds } from '#lib/seconds.ts';
import { playable } from '#lib/streams/fixtures/streams.ts';
import { FakeVideo, fakeServices, settle } from './fixtures/fake-player.ts';
import { NowPlaying, type NowPlayingRoom } from './now-playing.svelte.ts';
import { WatchChoices } from './watch-choice.ts';
import { PlayerState } from './player-state.svelte.ts';
import type { WatchItem } from './watch-item.ts';
import type { StreamMedia } from '#lib/streams/stream-media.ts';

// SvelteKit's `goto` settles once its navigation ended, which the tests tell themselves.
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => new Promise<void>(() => undefined)) }));

const seriesId = tmdbId(1396);

/** The catalog's rules of the day the tests run on. */
const today = () => rulesOn('2026-12-09');

/** Episode `number` of season 1, which aired on `airDate`. */
function episode(number: number, airDate = '2008-01-20'): Episode {
	return {
		seriesId,
		seasonNumber: v.parse(seasonNumberSchema, 1),
		episodeNumber: v.parse(episodeNumberSchema, number),
		name: `Episode ${String(number)}`,
		airDate: date(airDate),
		aired: true,
		browsable: true
	};
}

/**
 * The watch item of episode `of`, which shows to the user browsing (with the default content
 * filters) if its series' page does (`browsable.title`: `false` makes the series adult) and the
 * episode does (`browsable.episode`: `false` makes it air in a month).
 */
function watchItem(
	of: Episode,
	browsable: { readonly title?: boolean; readonly episode?: boolean } = {}
): WatchItem {
	return {
		media: {
			kind: 'episode',
			seriesId,
			season: of.seasonNumber,
			episode: of.episodeNumber
		},
		title: {
			kind: 'tv',
			id: seriesId,
			name: 'Breaking Bad',
			releaseDate: date('2008-01-20'),
			adult: browsable.title === false,
			softcore: false
		},
		episode: browsable.episode === false ? { ...of, airDate: date('2027-01-09') } : of,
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
		() => undefined,
		new WatchChoices(),
		today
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
			(media) => (media.kind === 'episode' && media.episode === 2 ? seconds(600) : undefined),
			new WatchChoices(),
			today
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

	it("goes to another episode's page from the player's page as the user's choice", async () => {
		const fake = fakeServices([playable('Light', 1080)]);
		const player = new PlayerState(() => Promise.resolve(fake.services));
		player.attach(new FakeVideo());
		const nowPlaying = new NowPlaying(
			player,
			() => new Promise(() => undefined),
			() => undefined,
			new WatchChoices(),
			today
		);
		nowPlaying.navigated(watchItem(episode(1)));
		await settle();
		vi.mocked(goto).mockClear();
		nowPlaying.playEpisode(episode(2));
		expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {
			replace: true,
			reset: false
		});
	});

	describe('switchTo', () => {
		/**
		 * A player whose loads wait for `finish`, playing episode 1 on its page, under the catalog's
		 * `rules` of the moment; in `room` if given, joined before (`leave` makes it go away).
		 */
		async function playingEpisodeOne(
			first: WatchItem = watchItem(episode(1)),
			rules: () => CatalogRules = today,
			room?: NowPlayingRoom
		) {
			const fake = fakeServices([playable('Light', 1080)]);
			let sveltekitNavigating = false;
			const choices = new WatchChoices(() => sveltekitNavigating);
			const player = new PlayerState(() => Promise.resolve(fake.services));
			const video = new FakeVideo();
			player.attach(video);
			const loads: {
				readonly media: StreamMedia;
				readonly finish: (result: CatalogResult<WatchItem>) => Promise<void>;
			}[] = [];
			const nowPlaying = new NowPlaying(
				player,
				(media) =>
					new Promise((resolve) => {
						loads.push({
							media,
							finish: (result) => {
								resolve(result);
								return settle();
							}
						});
					}),
				() => undefined,
				choices,
				rules
			);
			const opened: StreamMedia[] = [];
			player.onEvent((event) => {
				if (event.type === 'opened') opened.push(event.media);
			});
			const leave = room === undefined ? () => undefined : nowPlaying.joinRoom(room);
			nowPlaying.navigated(first);
			await settle();
			vi.mocked(goto).mockClear();
			return {
				player,
				video,
				nowPlaying,
				choices,
				loads,
				opened,
				engines: fake.engines,
				fake,
				leave,
				/** Whether SvelteKit has a navigation under way, from now on. */
				setSveltekitNavigating: (value: boolean) => {
					sveltekitNavigating = value;
				}
			};
		}

		const second = watchItem(episode(2)).media;

		/** A navigation's `complete`, which `cancel` rejects as SvelteKit does a cancelled one's. */
		function cancellable() {
			let cancel: () => void = () => undefined;
			const complete = new Promise<void>((_resolve, reject) => {
				cancel = () => {
					reject(new Error('navigation cancelled'));
				};
			});
			return { complete, cancel };
		}
		const seriesPage = new URL('https://localhost/series/1396');
		/** A navigation's `complete`, while it is under way. */
		const underWay = new Promise<void>(() => undefined);

		it('does nothing while the player is closed', () => {
			const player = new PlayerState(() => Promise.resolve(fakeServices([]).services));
			const load = vi.fn(() => new Promise<CatalogResult<WatchItem>>(() => undefined));
			const nowPlaying = new NowPlaying(player, load, () => undefined, new WatchChoices(), today);
			nowPlaying.switchTo(second);
			expect(load).not.toHaveBeenCalled();
			expect(nowPlaying.media).toBeUndefined();
		});

		it('stops the one open at once and switches in place in picture-in-picture', async () => {
			const { player, video, nowPlaying, loads, opened } = await playingEpisodeOne();
			video.dispatchEvent(new Event('enterpictureinpicture'));
			nowPlaying.navigated(undefined);
			nowPlaying.switchTo(second);
			expect([player.status, player.media]).toEqual(['idle', undefined]);
			expect(nowPlaying.switching).toEqual({ media: second });
			expect(nowPlaying.media).toEqual(second);
			expect(loads.map((load) => load.media)).toEqual([second]);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(player.media).toEqual(second);
			expect(nowPlaying.item?.media).toEqual(second);
			expect(nowPlaying.switching).toBeUndefined();
			expect(opened).toEqual([watchItem(episode(1)).media, second]);
			expect(goto).not.toHaveBeenCalled();
		});

		it("makes the player's page follow once, the player opening only once", async () => {
			const { player, nowPlaying, loads, opened, engines } = await playingEpisodeOne();
			nowPlaying.switchTo(second);
			expect(goto).not.toHaveBeenCalled();
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {
				replace: true,
				reset: false
			});
			// The page's own load ends the navigation with the same movie or episode.
			nowPlaying.navigated(watchItem(episode(2)));
			await settle();
			expect(player.media).toEqual(second);
			expect(opened).toEqual([watchItem(episode(1)).media, second]);
			expect(engines).toHaveLength(2);
		});

		it('keeps a newer switch when the page following an earlier one arrives', async () => {
			const { player, nowPlaying, loads, opened } = await playingEpisodeOne();
			const openings: StreamMedia[] = [];
			nowPlaying.joinRoom({
				opening: (item) => {
					openings.push(item.media);
					return { position: seconds(0), paused: false };
				}
			});
			const third = watchItem(episode(3)).media;
			nowPlaying.switchTo(second);
			await loads[0]?.finish(success(watchItem(episode(2))));
			nowPlaying.switchTo(third);
			vi.mocked(goto).mockClear();
			// The page of episode 2, which the first switch's completion navigated to, arrives.
			nowPlaying.navigated(watchItem(episode(2)));
			await settle();
			expect(nowPlaying.switching).toEqual({ media: third });
			expect(player.media).toBeUndefined();
			expect(openings).toEqual([second]);
			await loads[1]?.finish(success(watchItem(episode(3))));
			expect(player.media).toEqual(third);
			expect(openings).toEqual([second, third]);
			expect(opened).toEqual([watchItem(episode(1)).media, second, third]);
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/3', {
				replace: true,
				reset: false
			});
		});

		it("says so when it can't load, never going back to the one before, until tried again", async () => {
			const { player, nowPlaying, loads } = await playingEpisodeOne();
			nowPlaying.switchTo(second);
			await loads[0]?.finish(failure({ kind: 'network' }));
			expect(nowPlaying.switching).toEqual({ media: second, error: { kind: 'network' } });
			expect([player.status, player.media, nowPlaying.item]).toEqual([
				'idle',
				undefined,
				undefined
			]);
			expect(goto).not.toHaveBeenCalled();
			nowPlaying.retry();
			expect(nowPlaying.switching).toEqual({ media: second });
			await loads[1]?.finish(success(watchItem(episode(2))));
			expect(player.media).toEqual(second);
			expect(nowPlaying.switching).toBeUndefined();
		});

		it("closes the player's page as the room goes away mid-switch, never reopening the one before", async () => {
			const { player, nowPlaying, loads } = await playingEpisodeOne();
			const room = { opening: vi.fn() };
			let leave = nowPlaying.joinRoom(room);
			nowPlaying.cinema = true;
			nowPlaying.switchTo(second);
			leave();
			expect([nowPlaying.switching, nowPlaying.media, nowPlaying.item]).toEqual([
				undefined,
				undefined,
				undefined
			]);
			expect(nowPlaying.cinema).toBe(false);
			// The series' page takes the place of the player's page of episode 1.
			expect(goto).toHaveBeenCalledExactlyOnceWith('/series/1396', { replace: true });
			await loads[0]?.finish(success(watchItem(episode(2))));
			nowPlaying.navigated(undefined);
			await settle();
			expect([player.media, nowPlaying.media]).toEqual([undefined, undefined]);
			// The user opens episode 1 again, in a room again, whose switch fails.
			nowPlaying.navigated(watchItem(episode(1)));
			await settle();
			vi.mocked(goto).mockClear();
			leave = nowPlaying.joinRoom(room);
			nowPlaying.switchTo(second);
			await loads[1]?.finish(failure({ kind: 'network' }));
			expect(nowPlaying.switching?.error).toEqual({ kind: 'network' });
			leave();
			expect([nowPlaying.switching, nowPlaying.media]).toEqual([undefined, undefined]);
			expect(goto).toHaveBeenCalledExactlyOnceWith('/series/1396', { replace: true });
			expect(room.opening).not.toHaveBeenCalled();
		});

		it('goes home as the room goes away mid-switch on the page of a title hidden from the user', async () => {
			// The room's series, which the user's content filters hide, or not aired yet.
			const { nowPlaying, leave } = await playingEpisodeOne(
				watchItem(episode(1), { title: false }),
				today,
				{ opening: vi.fn() }
			);
			nowPlaying.switchTo(second);
			leave();
			expect(goto).toHaveBeenCalledExactlyOnceWith('/', { replace: true });
		});

		it('closes the player as the room goes away while the page of its switch is on its way', async () => {
			const { player, nowPlaying, loads, fake } = await playingEpisodeOne();
			const room = {
				opening: vi.fn(() => ({ position: seconds(0), paused: false }))
			};
			const leave = nowPlaying.joinRoom(room);
			nowPlaying.cinema = true;
			nowPlaying.switchTo(second);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(player.media).toEqual(second);
			vi.mocked(goto).mockClear();
			leave();
			await settle();
			expect([player.status, player.media, nowPlaying.media, nowPlaying.item]).toEqual([
				'idle',
				undefined,
				undefined,
				undefined
			]);
			expect(nowPlaying.cinema).toBe(false);
			expect(fake.pictureInPicture.exits).toBe(0);
			// The series' page takes the place of the player's page of episode 1, and of the
			// navigation to episode 2's, which would load it as the user browses.
			expect(goto).toHaveBeenCalledExactlyOnceWith('/series/1396', { replace: true });
			nowPlaying.navigated(undefined);
			await settle();
			expect(player.media).toBeUndefined();
			expect(room.opening).toHaveBeenCalledOnce();
		});

		it('closes the picture-in-picture window as the room goes away mid-switch', async () => {
			const { player, video, nowPlaying, loads, fake } = await playingEpisodeOne();
			const room = { opening: vi.fn() };
			video.dispatchEvent(new Event('enterpictureinpicture'));
			nowPlaying.navigated(undefined);
			const leave = nowPlaying.joinRoom(room);
			nowPlaying.switchTo(second);
			leave();
			await settle();
			expect(fake.pictureInPicture.exits).toBe(1);
			expect([nowPlaying.switching, nowPlaying.media]).toEqual([undefined, undefined]);
			// The page shown stays.
			expect(goto).not.toHaveBeenCalled();
			video.dispatchEvent(new Event('leavepictureinpicture'));
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect([player.pictureInPicture, player.media, nowPlaying.media]).toEqual([
				false,
				undefined,
				undefined
			]);
			expect(room.opening).not.toHaveBeenCalled();
		});

		it('keeps the player playing as the room goes away after the user left the page of its switch', async () => {
			const { player, video, nowPlaying, loads, fake } = await playingEpisodeOne();
			const room = {
				opening: vi.fn(() => ({ position: seconds(0), paused: false }))
			};
			video.dispatchEvent(new Event('enterpictureinpicture'));
			const leave = nowPlaying.joinRoom(room);
			nowPlaying.switchTo(second);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {
				replace: true,
				reset: false
			});
			// The user pressed Back while episode 2's page was on its way: another page shows.
			nowPlaying.navigated(undefined);
			vi.mocked(goto).mockClear();
			leave();
			await settle();
			expect([player.media, player.paused, nowPlaying.media]).toEqual([second, false, second]);
			expect([fake.pictureInPicture.exits, vi.mocked(goto).mock.calls]).toEqual([0, []]);
		});

		it('leaves the player and its page alone as the room goes away outside a switch', async () => {
			const { player, nowPlaying, fake } = await playingEpisodeOne();
			const leave = nowPlaying.joinRoom({ opening: vi.fn() });
			leave();
			await settle();
			expect(player.media).toEqual(watchItem(episode(1)).media);
			expect([fake.pictureInPicture.exits, vi.mocked(goto).mock.calls]).toEqual([0, []]);
		});

		it('keeps playing in picture-in-picture as the room goes away, on what the user sees', async () => {
			const { player, video, nowPlaying, fake } = await playingEpisodeOne();
			video.dispatchEvent(new Event('enterpictureinpicture'));
			nowPlaying.navigated(undefined);
			const leave = nowPlaying.joinRoom({ opening: vi.fn() });
			leave();
			await settle();
			expect([player.media, nowPlaying.media]).toEqual([
				watchItem(episode(1)).media,
				watchItem(episode(1)).media
			]);
			expect([fake.pictureInPicture.exits, vi.mocked(goto).mock.calls]).toEqual([0, []]);
		});

		it('closes the player in picture-in-picture as the room goes away, on what the user doesn’t see', async () => {
			// The room's special, while "Show specials" is off.
			const { player, video, nowPlaying, fake, leave } = await playingEpisodeOne(
				watchItem(episode(1), { episode: false }),
				today,
				{ opening: vi.fn() }
			);
			video.dispatchEvent(new Event('enterpictureinpicture'));
			nowPlaying.navigated(undefined);
			leave();
			await settle();
			expect([player.status, player.media, nowPlaying.media, nowPlaying.item]).toEqual([
				'idle',
				undefined,
				undefined,
				undefined
			]);
			expect(fake.pictureInPicture.exits).toBe(1);
			// The page shown stays.
			expect(goto).not.toHaveBeenCalled();
		});

		it("leaves the player's page of what the user doesn't see as the room goes away", async () => {
			// The room's episode, not aired yet, of a series that has.
			const { player, nowPlaying, fake, leave } = await playingEpisodeOne(
				watchItem(episode(1), { episode: false }),
				today,
				{ opening: vi.fn() }
			);
			nowPlaying.cinema = true;
			leave();
			await settle();
			expect([player.media, nowPlaying.media, nowPlaying.cinema]).toEqual([
				undefined,
				undefined,
				false
			]);
			expect(fake.pictureInPicture.exits).toBe(0);
			expect(goto).toHaveBeenCalledExactlyOnceWith('/series/1396', { replace: true });
		});

		it('judges what the user sees as the room goes away, with the settings and day of then', async () => {
			let rules = rulesOn('2026-12-09', { showAdult: true });
			// The room's adult series, shown to the user as it loaded.
			const adult = await playingEpisodeOne(watchItem(episode(1), { title: false }), () => rules, {
				opening: vi.fn()
			});
			rules = rulesOn('2026-12-09');
			adult.leave();
			await settle();
			expect([adult.player.media, adult.nowPlaying.media]).toEqual([undefined, undefined]);
			expect(goto).toHaveBeenCalledExactlyOnceWith('/', { replace: true });
			vi.mocked(goto).mockClear();
			// The room's episode, airing tomorrow as it loaded; the room goes away after midnight.
			rules = rulesOn('2026-12-09');
			const tomorrow = watchItem(episode(1, '2026-12-10'));
			const aired = await playingEpisodeOne(tomorrow, () => rules, { opening: vi.fn() });
			rules = rulesOn('2026-12-10');
			aired.leave();
			await settle();
			expect(aired.player.media).toEqual(tomorrow.media);
			expect(goto).not.toHaveBeenCalled();
		});

		it('never opens, out of a room, the page only the room could load, which gives way', async () => {
			const player = new PlayerState(() => Promise.resolve(fakeServices([]).services));
			const nowPlaying = new NowPlaying(
				player,
				() => new Promise(() => undefined),
				() => undefined,
				new WatchChoices(() => false),
				today
			);
			// The room plays an unaired episode with the player closed: its page is on its way as
			// the room goes away.
			let leave = nowPlaying.joinRoom({ opening: vi.fn() });
			leave();
			vi.mocked(goto).mockClear();
			nowPlaying.navigated(watchItem(episode(1), { episode: false }));
			await settle();
			expect([player.media, nowPlaying.media, nowPlaying.item]).toEqual([
				undefined,
				undefined,
				undefined
			]);
			expect(goto).toHaveBeenCalledExactlyOnceWith('/series/1396', { replace: true });
			// The room's series, hidden from the user: the home page.
			leave = nowPlaying.joinRoom({ opening: vi.fn() });
			leave();
			vi.mocked(goto).mockClear();
			nowPlaying.navigated(watchItem(episode(1), { title: false }));
			await settle();
			expect(player.media).toBeUndefined();
			expect(goto).toHaveBeenCalledExactlyOnceWith('/', { replace: true });
			// In a room, it opens.
			nowPlaying.joinRoom({ opening: vi.fn() });
			nowPlaying.navigated(watchItem(episode(1), { title: false }));
			await settle();
			expect(player.media).toEqual(watchItem(episode(1)).media);
		});

		it('never follows a switch while the user goes back, the page reached deciding', async () => {
			const { player, nowPlaying, choices, loads } = await playingEpisodeOne();
			nowPlaying.switchTo(second);
			// Back, pressed as the room's episode loads: the series' page loads.
			choices.navigationStarts('popstate', seriesPage, underWay);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(player.media).toEqual(second);
			expect(goto).not.toHaveBeenCalled();
			choices.navigationEnded('popstate', seriesPage);
			nowPlaying.navigated(undefined);
			await settle();
			expect([player.media, nowPlaying.media]).toEqual([undefined, undefined]);
			expect(goto).not.toHaveBeenCalled();
		});

		it('never follows a switch while a link loads, the page reached deciding', async () => {
			const { player, nowPlaying, choices, loads, opened } = await playingEpisodeOne();
			const third = watchItem(episode(3)).media;
			const thirdPage = new URL('https://localhost/watch/series/1396/1/3');
			nowPlaying.switchTo(second);
			// The user picks episode 3 in the player's list as the room's episode loads.
			choices.navigationStarts('link', thirdPage, underWay);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(goto).not.toHaveBeenCalled();
			choices.navigationEnded('link', thirdPage);
			nowPlaying.navigated(watchItem(episode(3)));
			await settle();
			expect(player.media).toEqual(third);
			expect(opened).toEqual([watchItem(episode(1)).media, second, third]);
			expect(goto).not.toHaveBeenCalled();
		});

		it('follows a switch once the user’s navigation under way is cancelled', async () => {
			const { player, nowPlaying, choices, loads, opened } = await playingEpisodeOne();
			const link = cancellable();
			nowPlaying.switchTo(second);
			choices.navigationStarts('link', seriesPage, link.complete);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(goto).not.toHaveBeenCalled();
			link.cancel();
			await settle();
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {
				replace: true,
				reset: false
			});
			nowPlaying.navigated(watchItem(episode(2)));
			await settle();
			expect(player.media).toEqual(second);
			expect(opened).toEqual([watchItem(episode(1)).media, second]);
		});

		it('follows a switch once history to a fragment aborted the user’s navigation', async () => {
			const { nowPlaying, choices, loads, setSveltekitNavigating } = await playingEpisodeOne();
			nowPlaying.switchTo(second);
			choices.navigationStarts('link', seriesPage, underWay);
			setSveltekitNavigating(true);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(goto).not.toHaveBeenCalled();
			// Back to the skip link's entry: SvelteKit drops the link's navigation, and goes idle
			// without `afterNavigate`, nor settling its outcome.
			choices.historyTraversed(new URL('https://localhost/watch/series/1396/1/1#content'));
			setSveltekitNavigating(false);
			choices.navigationIdle();
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {
				replace: true,
				reset: false
			});
		});

		it('follows a switch again once history to a fragment aborted the navigation to its page', async () => {
			const { nowPlaying, choices, loads, setSveltekitNavigating } = await playingEpisodeOne();
			const secondPage = ['/watch/series/1396/1/2', { replace: true, reset: false }];
			nowPlaying.switchTo(second);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(vi.mocked(goto).mock.calls).toEqual([secondPage]);
			// The page following loads; Back to the skip link's entry drops it, SvelteKit going idle
			// without `afterNavigate`, the page of episode 1 still shown.
			setSveltekitNavigating(true);
			choices.historyTraversed(new URL('https://localhost/watch/series/1396/1/1#content'));
			setSveltekitNavigating(false);
			choices.navigationIdle();
			expect(vi.mocked(goto).mock.calls).toEqual([secondPage, secondPage]);
		});

		it('never follows again a switch a newer one overtook, once its page’s navigation is dropped', async () => {
			const { nowPlaying, choices, loads, setSveltekitNavigating } = await playingEpisodeOne();
			const third = watchItem(episode(3)).media;
			nowPlaying.switchTo(second);
			await loads[0]?.finish(success(watchItem(episode(2))));
			vi.mocked(goto).mockClear();
			setSveltekitNavigating(true);
			// The room moves on to episode 3 as the page of episode 2 loads, then that navigation
			// is dropped.
			nowPlaying.switchTo(third);
			choices.historyTraversed(new URL('https://localhost/watch/series/1396/1/1#content'));
			setSveltekitNavigating(false);
			choices.navigationIdle();
			expect(goto).not.toHaveBeenCalled();
			await loads[1]?.finish(success(watchItem(episode(3))));
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/3', {
				replace: true,
				reset: false
			});
		});

		it('drops the room’s page waiting for the user’s navigation as the room goes away', async () => {
			const choices = new WatchChoices(() => false);
			const nowPlaying = new NowPlaying(
				new PlayerState(() => Promise.resolve(fakeServices([]).services)),
				() => new Promise(() => undefined),
				() => undefined,
				choices,
				today
			);
			const leave = nowPlaying.joinRoom({ opening: vi.fn() });
			vi.mocked(goto).mockClear();
			const link = cancellable();
			choices.navigationStarts('link', seriesPage, link.complete);
			nowPlaying.openPage(second);
			leave();
			link.cancel();
			await settle();
			expect(goto).not.toHaveBeenCalled();
		});

		it('opens the room’s page with the player closed only once the user’s navigation is over', async () => {
			const choices = new WatchChoices(() => false);
			const nowPlaying = new NowPlaying(
				new PlayerState(() => Promise.resolve(fakeServices([]).services)),
				() => new Promise(() => undefined),
				() => undefined,
				choices,
				today
			);
			vi.mocked(goto).mockClear();
			nowPlaying.openPage(second);
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {});
			vi.mocked(goto).mockClear();
			// A link the user clicked loads: the page it reaches decides.
			choices.navigationStarts('link', seriesPage, underWay);
			nowPlaying.openPage(second);
			choices.navigationEnded('link', seriesPage);
			nowPlaying.navigated(undefined);
			await settle();
			expect(goto).not.toHaveBeenCalled();
			// Cancelled, it leaves the page shown, which gives way to the room's.
			const link = cancellable();
			choices.navigationStarts('link', seriesPage, link.complete);
			nowPlaying.openPage(second);
			expect(goto).not.toHaveBeenCalled();
			link.cancel();
			await settle();
			expect(goto).toHaveBeenCalledExactlyOnceWith('/watch/series/1396/1/2', {});
		});

		it('leaves the player’s page as the room goes away only once the user’s navigation is cancelled', async () => {
			const { nowPlaying, choices } = await playingEpisodeOne();
			const leave = nowPlaying.joinRoom({ opening: vi.fn() });
			nowPlaying.switchTo(second);
			const link = cancellable();
			choices.navigationStarts('link', seriesPage, link.complete);
			leave();
			expect(nowPlaying.media).toBeUndefined();
			expect(goto).not.toHaveBeenCalled();
			link.cancel();
			await settle();
			expect(goto).toHaveBeenCalledExactlyOnceWith('/series/1396', { replace: true });
		});

		it('drops a switch overtaken by another, or by the user leaving the player', async () => {
			const { player, nowPlaying, loads } = await playingEpisodeOne();
			nowPlaying.switchTo(second);
			const first = watchItem(episode(1)).media;
			nowPlaying.switchTo(first);
			await loads[0]?.finish(success(watchItem(episode(2))));
			expect(player.media).toBeUndefined();
			await loads[1]?.finish(success(watchItem(episode(1))));
			expect(player.media).toEqual(first);
			nowPlaying.switchTo(second);
			nowPlaying.navigated(undefined);
			await loads[2]?.finish(success(watchItem(episode(2))));
			expect([player.media, nowPlaying.media]).toEqual([undefined, undefined]);
		});
	});
});
