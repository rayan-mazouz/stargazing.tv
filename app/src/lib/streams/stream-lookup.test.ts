/**
 * Tests of a stream lookup, with telescope's `findStreams` replaced by reports the test sends one
 * at a time: when a stream starts, which comes next after a failure, and why none is left.
 * @module
 */

import type { Provider, ProviderReport, Stream, Variant } from '@stargazing/telescope';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { episodeNumberSchema, seasonNumberSchema, tmdbIdSchema } from '#lib/catalog/ids.ts';
import { seconds } from '#lib/seconds.ts';
import * as v from 'valibot';
import type { MediaSupport } from './decoding.ts';
import { telescopeStream, telescopeVariant } from './fixtures/streams.ts';
import { ProviderHistory } from './provider-history.ts';
import {
	lookUpStreams,
	PROBE_DEADLINE_MS,
	type FindStreams,
	type ProbeVariant,
	type StreamLookup
} from './stream-lookup.ts';
import type { StreamMedia } from './stream-media.ts';

const media: StreamMedia = {
	kind: 'episode',
	seriesId: v.parse(tmdbIdSchema, 1396),
	season: v.parse(seasonNumberSchema, 1),
	episode: v.parse(episodeNumberSchema, 1)
};

/** A device that decodes H.264 and AAC, and nothing else. */
const device: MediaSupport = {
	isTypeSupported: (type) => type.includes('avc1') || type.includes('mp4a'),
	decodingInfo: () => Promise.resolve({ supported: true })
};

const providers: readonly Provider[] = [
	{
		name: 'Light',
		supports4k: true,
		siteStatus: 'ok',
		audio: undefined,
		versionOf: undefined,
		tier: 1,
		language: undefined
	},
	{
		name: 'Nebula',
		supports4k: false,
		siteStatus: 'ok',
		audio: undefined,
		versionOf: undefined,
		tier: 1,
		language: undefined
	},
	{
		name: 'Polaris',
		supports4k: false,
		siteStatus: 'ok',
		audio: undefined,
		versionOf: undefined,
		tier: 1,
		language: undefined
	}
];

/** Reports the test sends one at a time, as an async iterable ended by `end`. */
function reportQueue(): {
	reports: AsyncIterable<ProviderReport>;
	send: (report: ProviderReport) => void;
	end: () => void;
} {
	const queued: (ProviderReport | undefined)[] = [];
	let wake: (() => void) | undefined;
	const push = (item: ProviderReport | undefined): void => {
		queued.push(item);
		wake?.();
	};
	async function* reports(): AsyncGenerator<ProviderReport> {
		for (;;) {
			if (queued.length === 0) {
				await new Promise<void>((resolve) => {
					wake = resolve;
				});
			}
			const item = queued.shift();
			if (item === undefined) return;
			yield item;
		}
	}
	return {
		reports: reports(),
		send: push,
		end: () => {
			push(undefined);
		}
	};
}

/** A probe that finds nothing to read: every variant stays as its playlist describes it. */
const unreadable: ProbeVariant = () =>
	Promise.resolve({ ok: false, error: { kind: 'network', message: 'offline' } });

/** A probe each call of which waits for the test's answer, or for its signal to abort. */
function controlledProbe() {
	const calls: {
		readonly url: string;
		readonly signal: AbortSignal | undefined;
		/** Answers with what the media says, or as unreadable (`undefined`). */
		readonly answer: (found: Partial<Variant> | undefined) => void;
	}[] = [];
	const probe: ProbeVariant = (_stream, variant, options) =>
		new Promise((resolve) => {
			options?.signal?.addEventListener(
				'abort',
				() => {
					resolve({ ok: false, error: { kind: 'aborted', message: 'aborted' } });
				},
				{ once: true }
			);
			calls.push({
				url: variant.url,
				signal: options?.signal,
				answer: (found) => {
					resolve(
						found === undefined
							? { ok: false, error: { kind: 'invalidResponse', message: 'unreadable' } }
							: { ok: true, value: { ...variant, ...found } }
					);
				}
			});
		});
	return { probe, calls };
}

/** Starts a lookup over a report queue. */
async function start(
	history = new ProviderHistory(),
	controller = new AbortController(),
	probe: ProbeVariant = unreadable
) {
	const queue = reportQueue();
	const asked: Parameters<FindStreams>[] = [];
	const find: FindStreams = (...parameters) => {
		asked.push(parameters);
		return Promise.resolve({
			ok: true,
			value: Object.assign(queue.reports, { providers, providerListFailure: undefined })
		});
	};
	const result = await lookUpStreams(
		media,
		{
			hints: {
				runtime: seconds(2880),
				episodePlace: { inSeason: 13, acrossSeasons: 593 },
				title: undefined
			},
			signal: controller.signal,
			support: device,
			history,
			fetch: () => Promise.reject(new Error('unused')),
			audioLanguage: 'en'
		},
		find,
		probe
	);
	if (!result.ok) throw new Error('expected a lookup');
	return { lookup: result.value, queue, asked, controller, history };
}

/** An `available` report of `stream`. */
function available(stream: Stream): ProviderReport {
	return { provider: stream.provider, status: 'available', stream };
}

/** Lets pending promises and the reports' loop run. */
function settle(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The provider statuses of `lookup`. */
function statuses(lookup: StreamLookup): string[] {
	return lookup.providers.map((state) => `${state.name}: ${state.status}`);
}

afterEach(() => {
	vi.useRealTimers();
});

describe('lookUpStreams', () => {
	it('asks telescope with the proxy fetch, the signal, the runtime and the episode’s place', async () => {
		const { asked, controller } = await start();
		expect(asked).toHaveLength(1);
		expect(asked[0]?.[0]).toEqual({ kind: 'episode', tmdbId: 1396, season: 1, episode: 1 });
		expect(asked[0]?.[1]).toMatchObject({
			signal: controller.signal,
			runtimeSeconds: 2880,
			episodePlace: { inSeason: 13, acrossSeasons: 593 }
		});
	});

	it('fails when the provider list can’t be fetched', async () => {
		const find: FindStreams = () =>
			Promise.resolve({ ok: false, error: { kind: 'timeout', message: 'slow' } });
		const result = await lookUpStreams(
			media,
			{
				hints: { runtime: undefined, episodePlace: undefined, title: undefined },
				signal: new AbortController().signal,
				support: device,
				history: new ProviderHistory(),
				fetch: () => Promise.reject(new Error('unused')),
				audioLanguage: 'en'
			},
			find
		);
		expect(result).toEqual({ ok: false, error: { kind: 'timeout' } });
	});

	it('starts a 1080p stream once the only provider that could beat it failed', async () => {
		const { lookup, queue } = await start();
		let picked: string | undefined;
		void lookup.pick(new Set(), 'original').then((result) => {
			picked = result.ok ? result.value.provider : result.error.kind;
		});
		queue.send(available(telescopeStream('Nebula', [telescopeVariant(1080)])));
		await settle();
		expect(picked).toBeUndefined();
		expect(statuses(lookup)).toEqual(['Light: pending', 'Nebula: playable', 'Polaris: pending']);

		queue.send({ provider: 'Light', status: 'failed', reason: 'HTTP 500' });
		await settle();
		expect(picked).toBe('Nebula');
	});

	it('skips variants the device can’t decode, and providers with none', async () => {
		const { lookup, queue } = await start();
		const hevc = telescopeVariant(2160, { codecs: 'hvc1.2.4.L153.B0,mp4a.40.2' });
		const h264 = telescopeVariant(1080, { codecs: 'avc1.640028,mp4a.40.2' });
		queue.send(available(telescopeStream('Light', [hevc, h264])));
		queue.send(available(telescopeStream('Nebula', [{ ...hevc, url: 'https://n.example/4k' }])));
		queue.send({ provider: 'Polaris', status: 'notFound', reason: '404' });
		const picked = await lookup.pick(new Set(), 'original');
		expect(picked.ok && picked.value.startVariant.height).toBe(1080);
		await settle();
		expect(statuses(lookup)).toEqual([
			'Light: playable',
			'Nebula: undecodable',
			'Polaris: notFound'
		]);
	});

	it('starts with the variants described, then adds the others as probed', async () => {
		vi.useFakeTimers();
		const { probe, calls } = controlledProbe();
		const { lookup, queue } = await start(undefined, undefined, probe);
		const declared = telescopeVariant(2160, { codecs: 'avc1.640033,mp4a.40.2', bandwidth: 1 });
		queue.send(
			available(
				telescopeStream('Light', [
					declared,
					telescopeVariant(1080),
					telescopeVariant(720),
					telescopeVariant(480)
				])
			)
		);
		const picked = await lookup.pick(new Set(), 'original');
		if (!picked.ok) throw new Error('expected a stream');
		// The declared 4K starts while the others are still being probed.
		expect(picked.value.variants.map(({ height }) => height)).toEqual([2160]);
		expect(calls.map(({ url }) => url)).toEqual([
			'https://cdn.example.com/1080.m3u8',
			'https://cdn.example.com/720.m3u8',
			'https://cdn.example.com/480.m3u8'
		]);
		// Background probes have no deadline of their own.
		await vi.advanceTimersByTimeAsync(PROBE_DEADLINE_MS * 2);
		expect(calls.map(({ signal }) => signal?.aborted)).toEqual([false, false, false]);

		// The playlist's "1080p" is a 2592×1080 needing High 5.0; its "720p" is HEVC; its 480p
		// can't be read, and is checked with the assumed H.264 and AAC.
		calls[0]?.answer({ width: 2592, height: 1080, codecs: 'avc1.640032' });
		calls[1]?.answer({ width: 1280, height: 720, codecs: 'hvc1.1.6.L93.B0' });
		calls[2]?.answer(undefined);
		await vi.advanceTimersByTimeAsync(0);
		const [light] = lookup.providers;
		if (light?.status !== 'playable') throw new Error('expected Light playable');
		expect(
			light.stream.variants.map(({ width, height, nominalHeight }) => [
				width,
				height,
				nominalHeight
			])
		).toEqual([
			[3840, 2160, 2160],
			[2592, 1080, 1458],
			[853, 480, 480]
		]);
	});

	it('waits on probing while nothing described decodes, until the deadline', async () => {
		vi.useFakeTimers();
		const { probe, calls } = controlledProbe();
		const { lookup, queue } = await start(undefined, undefined, probe);
		// telescope probed the best variant: HEVC, which doesn't decode here.
		const stream = {
			...telescopeStream('Nebula', [
				telescopeVariant(1080, { codecs: 'hvc1.1.6.L120.B0,mp4a.40.2' }),
				telescopeVariant(720)
			]),
			probedVariantUrl: 'https://cdn.example.com/1080.m3u8'
		};
		queue.send(available(stream));
		queue.send({ provider: 'Light', status: 'notFound', reason: '404' });
		queue.send({ provider: 'Polaris', status: 'notFound', reason: '404' });
		let picked: number | string | undefined;
		void lookup.pick(new Set(), 'original').then((result) => {
			picked = result.ok ? result.value.startVariant.height : result.error.kind;
		});
		await vi.advanceTimersByTimeAsync(PROBE_DEADLINE_MS - 1);
		expect(picked).toBeUndefined();
		expect(statuses(lookup)).toEqual(['Light: notFound', 'Nebula: pending', 'Polaris: notFound']);

		// Past the deadline, the 720p is checked as its playlist describes it.
		await vi.advanceTimersByTimeAsync(1);
		expect(calls.map(({ signal }) => signal?.aborted)).toEqual([true]);
		expect(picked).toBe(720);
	});

	it('starts as soon as a probe the start waits on finds a variant that decodes', async () => {
		vi.useFakeTimers();
		const { probe, calls } = controlledProbe();
		const { lookup, queue } = await start(undefined, undefined, probe);
		const stream = {
			...telescopeStream('Nebula', [
				telescopeVariant(1080, { codecs: 'hvc1.1.6.L120.B0,mp4a.40.2' }),
				telescopeVariant(720),
				telescopeVariant(480)
			]),
			probedVariantUrl: 'https://cdn.example.com/1080.m3u8'
		};
		queue.send(available(stream));
		queue.send({ provider: 'Light', status: 'notFound', reason: '404' });
		queue.send({ provider: 'Polaris', status: 'notFound', reason: '404' });
		await vi.advanceTimersByTimeAsync(1000);
		calls[0]?.answer({ width: 1280, height: 534, codecs: 'avc1.64001f,mp4a.40.2' });
		const picked = await lookup.pick(new Set(), 'original');
		expect(picked.ok && picked.value.startVariant.width).toBe(1280);
		// The 480p's probe goes on in the background, past the deadline.
		await vi.advanceTimersByTimeAsync(PROBE_DEADLINE_MS);
		expect(calls.map(({ signal }) => signal?.aborted)).toEqual([false, false]);
	});

	it('stops probing when the lookup is stopped', async () => {
		const { probe, calls } = controlledProbe();
		const { lookup, queue, controller } = await start(undefined, undefined, probe);
		const declared = telescopeVariant(1080, { codecs: 'avc1.640028,mp4a.40.2' });
		queue.send(available(telescopeStream('Nebula', [declared, telescopeVariant(720)])));
		await settle();
		expect(calls.map(({ signal }) => signal?.aborted)).toEqual([false]);
		controller.abort();
		await settle();
		expect(calls.map(({ signal }) => signal?.aborted)).toEqual([true]);
		const [, nebula] = lookup.providers;
		expect(nebula?.status === 'playable' && nebula.stream.variants.length).toBe(1);
	});

	it('never probes again the variant telescope probed, checking it with the assumed codecs', async () => {
		const probed: string[] = [];
		const probe: ProbeVariant = (owner, variant) => {
			probed.push(variant.url);
			return unreadable(owner, variant);
		};
		const { lookup, queue } = await start(undefined, undefined, probe);
		// telescope couldn't read the best variant's media: its codecs stay unknown.
		const stream = {
			...telescopeStream('Nebula', [telescopeVariant(1080), telescopeVariant(720)]),
			probedVariantUrl: 'https://cdn.example.com/1080.m3u8'
		};
		queue.send(available(stream));
		queue.send({ provider: 'Light', status: 'notFound', reason: '404' });
		const picked = await lookup.pick(new Set(), 'original');
		expect(probed).toEqual(['https://cdn.example.com/720.m3u8']);
		// Checked as H.264 High and AAC-LC, what the providers serve.
		expect(picked.ok && picked.value.startVariant.url).toBe('https://cdn.example.com/1080.m3u8');
	});

	it('hands out the next stream after a failure, then says every one failed', async () => {
		const { lookup, queue } = await start();
		queue.send(available(telescopeStream('Light', [telescopeVariant(2160)])));
		queue.send(available(telescopeStream('Nebula', [telescopeVariant(1080)])));
		queue.send({ provider: 'Polaris', status: 'blocked', reason: '403' });
		queue.end();
		const first = await lookup.pick(new Set(), 'original');
		expect(first.ok && first.value.provider).toBe('Light');
		const second = await lookup.pick(new Set(['Light']), 'original');
		expect(second.ok && second.value.provider).toBe('Nebula');
		expect(await lookup.pick(new Set(['Light', 'Nebula']), 'original')).toEqual({
			ok: false,
			error: { kind: 'playbackFailed' }
		});
	});

	it('treats a title whose only streams are placeholders as not aired', async () => {
		const { lookup, queue } = await start();
		queue.send({ provider: 'Nebula', status: 'unreleased', reason: '60 s placeholder' });
		queue.send({ provider: 'Light', status: 'notFound', reason: '404' });
		queue.send({ provider: 'Polaris', status: 'failed', reason: 'timeout' });
		expect(await lookup.pick(new Set(), 'original')).toEqual({
			ok: false,
			error: { kind: 'notAired' }
		});
	});

	it('plays Vega’s stream first, even against a better quality from another provider', async () => {
		const queue = reportQueue();
		const asked: readonly Provider[] = [
			{
				name: 'Light',
				supports4k: true,
				siteStatus: 'ok',
				audio: undefined,
				versionOf: undefined,
				tier: 1,
				language: undefined
			},
			{
				name: 'Vega',
				supports4k: false,
				siteStatus: 'ok',
				audio: 'original',
				versionOf: undefined,
				tier: 1,
				language: undefined
			},
			{
				name: 'Vega Dub',
				supports4k: false,
				siteStatus: 'ok',
				audio: 'englishDub',
				versionOf: 'Vega',
				tier: 1,
				language: undefined
			}
		];
		const result = await lookUpStreams(
			media,
			{
				hints: { runtime: undefined, episodePlace: undefined, title: undefined },
				signal: new AbortController().signal,
				support: device,
				history: new ProviderHistory(),
				fetch: () => Promise.reject(new Error('unused')),
				audioLanguage: 'en'
			},
			() =>
				Promise.resolve({
					ok: true,
					value: Object.assign(queue.reports, { providers: asked, providerListFailure: undefined })
				}),
			unreadable
		);
		if (!result.ok) throw new Error('expected a lookup');
		const picked = result.value.pick(new Set(), 'englishDub');
		queue.send(available(telescopeStream('Light', [telescopeVariant(2160)])));
		queue.send(
			available({ ...telescopeStream('Vega', [telescopeVariant(720)]), audio: 'original' })
		);
		queue.send(
			available({ ...telescopeStream('Vega Dub', [telescopeVariant(720)]), audio: 'englishDub' })
		);
		const stream = await picked;
		expect(stream.ok && [stream.value.provider, stream.value.preferred]).toEqual([
			'Vega Dub',
			true
		]);
	});

	it("says the stream API is unavailable when only Vega's providers were asked and had nothing", async () => {
		const queue = reportQueue();
		const vega = [
			{
				name: 'Vega',
				supports4k: false,
				siteStatus: 'ok',
				audio: 'original',
				versionOf: undefined,
				tier: 1,
				language: undefined
			}
		] as const;
		const listFailure = { kind: 'network', message: 'api2.wing.st/servers: offline' } as const;
		const result = await lookUpStreams(
			media,
			{
				hints: { runtime: undefined, episodePlace: undefined, title: undefined },
				signal: new AbortController().signal,
				support: device,
				history: new ProviderHistory(),
				fetch: () => Promise.reject(new Error('unused')),
				audioLanguage: 'en'
			},
			() =>
				Promise.resolve({
					ok: true,
					value: Object.assign(queue.reports, { providers: vega, providerListFailure: listFailure })
				}),
			unreadable
		);
		if (!result.ok) throw new Error('expected a lookup');
		queue.send({ provider: 'Vega', status: 'notFound', reason: 'no episode' });
		queue.end();
		expect(await result.value.pick(new Set(), 'original')).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('names why nothing plays: not found, unsupported, unavailable', async () => {
		const notFound = await start();
		for (const { name } of providers) {
			notFound.queue.send({ provider: name, status: 'notFound', reason: '404' });
		}
		expect(await notFound.lookup.pick(new Set(), 'original')).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});

		const unsupported = await start();
		unsupported.queue.send(
			available(telescopeStream('Light', [telescopeVariant(2160, { codecs: 'av01.0.08M.08' })]))
		);
		unsupported.queue.end();
		expect(await unsupported.lookup.pick(new Set(), 'original')).toEqual({
			ok: false,
			error: { kind: 'unsupported' }
		});

		const unavailable = await start();
		unavailable.queue.send({ provider: 'Light', status: 'outdated', reason: 'changed' });
		unavailable.queue.end();
		expect(await unavailable.lookup.pick(new Set(), 'original')).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('records each provider’s outcome, so a failing one stops holding the start back', async () => {
		const history = new ProviderHistory();
		history.record('Light', 'failed');
		const { queue } = await start(history);
		queue.send({ provider: 'Light', status: 'failed', reason: 'HTTP 502' });
		await settle();
		expect(history.isUnreliable('Light')).toBe(true);

		const next = await start(history);
		next.queue.send(available(telescopeStream('Nebula', [telescopeVariant(1080)])));
		const picked = await next.lookup.pick(new Set(), 'original');
		expect(picked.ok && picked.value.provider).toBe('Nebula');
		expect(statuses(next.lookup)[0]).toBe('Light: pending');
		queue.end();
	});

	it('fails waiting picks with aborted when the lookup is stopped', async () => {
		const { lookup, controller } = await start();
		const picked = lookup.pick(new Set(), 'original');
		controller.abort();
		expect(await picked).toEqual({ ok: false, error: { kind: 'aborted' } });
	});

	it('tells listeners of each change until they stop listening', async () => {
		const { lookup, queue } = await start();
		let changes = 0;
		const stop = lookup.subscribe(() => changes++);
		queue.send({ provider: 'Light', status: 'notFound', reason: '404' });
		await settle();
		expect(changes).toBe(1);
		stop();
		queue.send({ provider: 'Nebula', status: 'notFound', reason: '404' });
		await settle();
		expect(changes).toBe(1);
	});
});
