/**
 * Runs every conformance case of `@stargazing/stream-proxy` against the desktop proxy: the real
 * `proxyStream` over the real `createStreamFetch`, whose requests to hosts are fakes behaving as
 * each case's hosts do, the way Electron's `net.request` reports them: a redirect status with a
 * `Location` as a redirect, with the URL Chromium resolves from it (WHATWG's `URL`, as lenient)
 * and the raw response headers, or as a failed request when Chromium can't resolve it; anything
 * else as a response. Android's JVM tests run the same cases.
 * @module
 */

import { STREAM_PROXY_RULES as RULES } from '@stargazing/stream-proxy';
import {
	caseQuery,
	CONFORMANCE_CASES,
	type ConformanceCase,
	type ConformanceHost
} from '@stargazing/stream-proxy/conformance';
import { PLAYBACK_HEADER_SETS, PLAYBACK_HEADERS } from '@stargazing/telescope';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeMessage, FakeRequest } from './fake-host-request.ts';
import { createStreamFetch } from './stream-host.ts';
import { proxyStream } from './stream-proxy.ts';

/** A request to a host the case asked. */
interface Asked {
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
}

/** `headers` with their names lowercased, as Electron and `Headers` give them. */
function lowercased(headers: Readonly<Record<string, string>>): Record<string, string> {
	return Object.fromEntries(
		Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])
	);
}

/** `headers` as Electron reports a response's: names lowercased, each value in a list. */
function electronHeaders(
	headers: Readonly<Record<string, string>>
): Record<string, readonly string[]> {
	return Object.fromEntries(
		Object.entries(lowercased(headers)).map(([name, value]) => [name, [value]])
	);
}

/**
 * A request for `url` answered, once sent, as `host` behaves; `undefined` when the case has no
 * host left.
 */
class ScriptedRequest extends FakeRequest {
	private readonly url: URL;
	private readonly host: ConformanceHost | undefined;

	constructor(url: URL, host: ConformanceHost | undefined) {
		super();
		this.url = url;
		this.host = host;
	}

	/** Reports a redirect to `location` as Electron does, or fails as Chromium does on a bad one. */
	private redirect(status: number, location: string, headers: Readonly<Record<string, string>>) {
		if (!URL.canParse(location, this.url)) {
			this.emit('error', new Error('net::ERR_INVALID_REDIRECT'));
			return;
		}
		const resolved = new URL(location, this.url).href;
		this.emit('redirect', status, 'GET', resolved, electronHeaders(headers));
	}

	override end(): void {
		super.end();
		process.nextTick(() => {
			this.play();
		});
	}

	private play(): void {
		const { host } = this;
		if (host === undefined) {
			this.emit('error', new Error('the case has no host left to ask'));
			return;
		}
		switch (host.kind) {
			case 'silent':
				return;
			case 'unreachable':
				this.emit('error', new Error('net::ERR_CONNECTION_REFUSED'));
				return;
			case 'answer':
			case 'stalledBody': {
				const headers = lowercased(host.headers);
				const location = headers['location'];
				if (RULES.redirects.statuses.includes(host.status) && location !== undefined) {
					this.redirect(host.status, location, host.headers);
					return;
				}
				const message = new FakeMessage(host.status, headers);
				this.respond(message);
				if (host.body !== '') message.push(new TextEncoder().encode(host.body));
				if (host.kind === 'answer') message.push(null);
				return;
			}
			default: {
				const unknown: never = host;
				throw new Error(`unknown host behaviour ${JSON.stringify(unknown)}`);
			}
		}
	}
}

/** The proxy's `StreamFetch` over requests answered as `hosts`, in order, and what each was asked. */
function scriptedHosts(hosts: readonly ConformanceHost[]) {
	const asked: Asked[] = [];
	const fetchStream = createStreamFetch((url, headers) => {
		const request = new ScriptedRequest(url, hosts[asked.length]);
		asked.push({ url: url.href, headers: { ...headers } });
		return request;
	});
	return { fetchStream, asked };
}

/** The request the page sends in `testCase`. */
function pageRequest({ request }: ConformanceCase): Request {
	const query = caseQuery(request);
	const url = `app://stargazing${RULES.path}${query === undefined ? '' : `?${query}`}`;
	return new Request(url, { method: request.method, headers: request.headers });
}

/**
 * The headers every request to a host must carry: the playback headers of the case's set, with
 * `range` when there is one.
 */
function sentHeaders(headerSet: string, range: string | undefined): Record<string, string> {
	const set = PLAYBACK_HEADER_SETS.find((name) => name === headerSet);
	if (set === undefined) throw new Error(`a case asking a host names an unknown set: ${headerSet}`);
	const headers: Record<string, string> = {
		...PLAYBACK_HEADERS[set],
		'Accept-Encoding': RULES.encoding
	};
	if (range !== undefined) headers[RULES.range.header] = range;
	return headers;
}

/** Whether reading `response`'s body to its end fails, the hosts' timers run out meanwhile. */
async function bodyFails(response: Response): Promise<boolean> {
	const reading = response.text().then(
		() => false,
		() => true
	);
	await vi.advanceTimersByTimeAsync(RULES.timeouts.bodyIdleMs);
	return reading;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

it.each(CONFORMANCE_CASES)('$name', async (testCase) => {
	const { expect: outcome } = testCase;
	const { fetchStream, asked } = scriptedHosts(testCase.hosts);
	const progress: { settled: boolean } = { settled: false };
	const pending = proxyStream(pageRequest(testCase), fetchStream).finally(() => {
		progress.settled = true;
	});
	// Each host that never answers takes the response timeout; the others answer at once.
	for (let step = 0; step <= testCase.hosts.length && !progress.settled; step++) {
		await vi.advanceTimersByTimeAsync(RULES.timeouts.responseMs);
	}
	const response = await pending;

	expect(response.status).toBe(outcome.status);
	expect(asked.map(({ url }) => url)).toStrictEqual(outcome.asked);
	for (const { headers } of asked) {
		expect(headers).toStrictEqual(sentHeaders(testCase.request.headerSet, outcome.range));
	}
	expect(Object.fromEntries(response.headers)).toStrictEqual(lowercased(outcome.passed));
	if (outcome.bodyFails) {
		expect(await bodyFails(response)).toBe(true);
	} else if (outcome.body === undefined) {
		await response.body?.cancel();
	} else {
		expect(await response.text()).toBe(outcome.body);
	}
});
