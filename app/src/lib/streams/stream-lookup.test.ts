/**
 * Tests of a stream lookup, with telescope's `findStreams` replaced by reports the test sends one
 * at a time: when a stream starts, which comes next after a failure, and why none is left.
 * @module
 */

import type { Provider, ProviderReport, Stream } from '@stargazing/telescope';
import { describe, expect, it } from 'vitest';
import { episodeNumberSchema, seasonNumberSchema, tmdbIdSchema } from '#lib/catalog/ids.ts';
import { seconds } from '#lib/seconds.ts';
import * as v from 'valibot';
import type { MediaSupport } from './decoding.ts';
import { telescopeStream, telescopeVariant } from './fixtures/streams.ts';
import { ProviderHistory } from './provider-history.ts';
import { lookUpStreams, type FindStreams, type StreamLookup } from './stream-lookup.ts';
import type { StreamMedia } from './stream-media.ts';

const media: StreamMedia = {
	kind: 'episode',
	seriesId: v.parse(tmdbIdSchema, 1396),
	season: v.parse(seasonNumberSchema, 1),
	episode: v.parse(episodeNumberSchema, 1)
};

/** A device that decodes H.264 and AAC, smoothly, and nothing else. */
const device: MediaSupport = {
	isTypeSupported: (type) => type.includes('avc1') || type.includes('mp4a'),
	decodingInfo: () => Promise.resolve({ supported: true, smooth: true })
};

const providers: readonly Provider[] = [
	{ name: 'Light', supports4k: true, siteStatus: 'ok' },
	{ name: 'Nebula', supports4k: false, siteStatus: 'ok' },
	{ name: 'Polaris', supports4k: false, siteStatus: 'ok' }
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

/** Starts a lookup over a report queue. */
async function start(history = new ProviderHistory(), controller = new AbortController()) {
	const queue = reportQueue();
	const asked: Parameters<FindStreams>[] = [];
	const find: FindStreams = (...parameters) => {
		asked.push(parameters);
		return Promise.resolve({ ok: true, value: Object.assign(queue.reports, { providers }) });
	};
	const result = await lookUpStreams(
		media,
		{
			runtime: seconds(2880),
			signal: controller.signal,
			support: device,
			history,
			fetch: () => Promise.reject(new Error('unused'))
		},
		find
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

describe('lookUpStreams', () => {
	it('asks telescope with the proxy fetch, the signal and the runtime', async () => {
		const { asked, controller } = await start();
		expect(asked).toHaveLength(1);
		expect(asked[0]?.[0]).toEqual({ kind: 'episode', tmdbId: 1396, season: 1, episode: 1 });
		expect(asked[0]?.[1]).toMatchObject({ signal: controller.signal, runtimeSeconds: 2880 });
	});

	it('fails when the provider list can’t be fetched', async () => {
		const find: FindStreams = () =>
			Promise.resolve({ ok: false, error: { kind: 'timeout', message: 'slow' } });
		const result = await lookUpStreams(
			media,
			{
				runtime: undefined,
				signal: new AbortController().signal,
				support: device,
				history: new ProviderHistory(),
				fetch: () => Promise.reject(new Error('unused'))
			},
			find
		);
		expect(result).toEqual({ ok: false, error: { kind: 'timeout' } });
	});

	it('starts a 1080p stream once the only provider that could beat it failed', async () => {
		const { lookup, queue } = await start();
		let picked: string | undefined;
		void lookup.pick(new Set()).then((result) => {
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
		const picked = await lookup.pick(new Set());
		expect(picked.ok && picked.value.startVariant.height).toBe(1080);
		await settle();
		expect(statuses(lookup)).toEqual([
			'Light: playable',
			'Nebula: undecodable',
			'Polaris: notFound'
		]);
	});

	it('hands out the next stream after a failure, then says every one failed', async () => {
		const { lookup, queue } = await start();
		queue.send(available(telescopeStream('Light', [telescopeVariant(2160)])));
		queue.send(available(telescopeStream('Nebula', [telescopeVariant(1080)])));
		queue.send({ provider: 'Polaris', status: 'blocked', reason: '403' });
		queue.end();
		const first = await lookup.pick(new Set());
		expect(first.ok && first.value.provider).toBe('Light');
		const second = await lookup.pick(new Set(['Light']));
		expect(second.ok && second.value.provider).toBe('Nebula');
		expect(await lookup.pick(new Set(['Light', 'Nebula']))).toEqual({
			ok: false,
			error: { kind: 'playbackFailed' }
		});
	});

	it('treats a title whose only streams are placeholders as not aired', async () => {
		const { lookup, queue } = await start();
		queue.send({ provider: 'Nebula', status: 'unreleased', reason: '60 s placeholder' });
		queue.send({ provider: 'Light', status: 'notFound', reason: '404' });
		queue.send({ provider: 'Polaris', status: 'failed', reason: 'timeout' });
		expect(await lookup.pick(new Set())).toEqual({ ok: false, error: { kind: 'notAired' } });
	});

	it('names why nothing plays: not found, unsupported, unavailable', async () => {
		const notFound = await start();
		for (const { name } of providers) {
			notFound.queue.send({ provider: name, status: 'notFound', reason: '404' });
		}
		expect(await notFound.lookup.pick(new Set())).toEqual({
			ok: false,
			error: { kind: 'notFound' }
		});

		const unsupported = await start();
		unsupported.queue.send(
			available(telescopeStream('Light', [telescopeVariant(2160, { codecs: 'av01.0.08M.08' })]))
		);
		unsupported.queue.end();
		expect(await unsupported.lookup.pick(new Set())).toEqual({
			ok: false,
			error: { kind: 'unsupported' }
		});

		const unavailable = await start();
		unavailable.queue.send({ provider: 'Light', status: 'outdated', reason: 'changed' });
		unavailable.queue.end();
		expect(await unavailable.lookup.pick(new Set())).toEqual({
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
		const picked = await next.lookup.pick(new Set());
		expect(picked.ok && picked.value.provider).toBe('Nebula');
		expect(statuses(next.lookup)[0]).toBe('Light: pending');
		queue.end();
	});

	it('fails waiting picks with aborted when the lookup is stopped', async () => {
		const { lookup, controller } = await start();
		const picked = lookup.pick(new Set());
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
