/**
 * telescope's services, faked for the end-to-end suites: the stream API (`api2.wing.st`, its
 * provider list and, in the end-to-end build, its exchange in the clear, see
 * `clear-exchange.ts`), the subtitle service (`subs2.wing.st`, its list and files), TheIntroDB
 * (`api.theintrodb.org`) and Castle's API (Rigel's, `api.hlowb.com` and `api.fstcy.com`), which
 * finds nothing. MegaPlay's (Vega's) pages and KissKH's API (Capella's) come through the stream
 * proxy, from the fake stream host, which has nothing for them. Each test says what every stream
 * API provider answers; the stream API points the found streams at the fake stream host
 * (`stream-host.ts`).
 * @module
 */

import type { BrowserContext, Route } from '@playwright/test';
import type { StreamHostName } from './stream-host.ts';

/** The providers telescope uses (its verified list). */
export type ProviderName = 'Light' | 'Nebula' | 'Polaris';

/** A stream of the fake host: which of its files, on which of its names. */
export type StreamLayout = 'light' | 'nebula' | 'polaris' | 'placeholder' | 'episode';

/** What a provider answers. */
export type ProviderAnswer =
	| {
			readonly kind: 'stream';
			readonly layout: StreamLayout;
			/** The host's name; `media.stream.test` when left out. */
			readonly host?: StreamHostName;
			/** Whether the reply lists the provider's English captions. */
			readonly captions?: boolean;
	  }
	/** The provider doesn't have the title. */
	| { readonly kind: 'notFound' }
	/** The stream API answers an HTTP error for the provider. */
	| { readonly kind: 'error' };

/** What telescope's services answer in a test. */
export interface StreamServices {
	readonly providers: Readonly<Record<ProviderName, ProviderAnswer>>;
	/** Providers whose answer waits until the test releases it (`release`). */
	readonly held?: readonly ProviderName[];
	/** The origin of each of the fake host's names; `https://{name}` when left out. */
	readonly hostOrigin?: (host: StreamHostName) => string;
}

/** Every provider serving its usual stream. */
export const EVERY_PROVIDER: StreamServices['providers'] = {
	Light: { kind: 'stream', layout: 'light', captions: true },
	Nebula: { kind: 'stream', layout: 'nebula' },
	Polaris: { kind: 'stream', layout: 'polaris' }
};

/** The subtitle service's files: two English, one French. */
export const SUBTITLE_FILES = [
	{ name: 'Spirited.Away.2001.1080p.BluRay.srt', language: 'en', type: 'srt' },
	{ name: 'Spirited.Away.2001.WEB.vtt', language: 'en', type: 'vtt' },
	{ name: 'Le.Voyage.de.Chihiro.2001.srt', language: 'fr', type: 'srt' }
] as const;

/** The text every subtitle file of the service shows, from 1 s to 30 s. */
export const SUBTITLE_TEXT = 'A line from the subtitle service.';

const SRT = `1\n00:00:01,000 --> 00:00:30,000\n${SUBTITLE_TEXT}\n`;
const WEBVTT = `WEBVTT\n\n00:00:01.000 --> 00:00:30.000\n${SUBTITLE_TEXT}\n`;

/** The paths of each layout's playlist on the fake host. */
const PLAYLIST_PATHS: Readonly<Record<StreamLayout, string>> = {
	light: '/light/master.m3u8',
	nebula: '/nebula/master.m3u8',
	polaris: '/polaris/index.m3u8',
	placeholder: '/placeholder/index.m3u8',
	episode: '/episode/index.m3u8'
};

/** The services allow every origin, as the real ones do. */
const CORS = { 'access-control-allow-origin': '*' };

/** The stream API's reply to `provider`, after any hold. */
function providerReply(
	answer: ProviderAnswer,
	hostOrigin: (host: StreamHostName) => string
): { readonly status: number; readonly body: unknown } {
	switch (answer.kind) {
		case 'notFound':
			return { status: 200, body: { status: 404, data: { error: 'Not Found' } } };
		case 'error':
			return { status: 502, body: {} };
		case 'stream': {
			const origin = hostOrigin(answer.host ?? 'media.stream.test');
			const captions =
				answer.captions === true
					? [{ type: 'vtt', id: 'en', url: `${origin}/captions/en.vtt`, language: 'en' }]
					: [];
			const stream = {
				type: 'hls',
				playlist: `${origin}${PLAYLIST_PATHS[answer.layout]}`,
				captions
			};
			return { status: 200, body: { status: 200, data: { stream: [stream] } } };
		}
		default: {
			const unhandled: never = answer;
			throw new Error(`Unhandled provider answer: ${String(unhandled)}`);
		}
	}
}

/** The provider a `POST /g` request names: `{ path: "/Light/movie", payload }`. */
function requestedProvider(body: string | null): ProviderName | undefined {
	let request: unknown;
	try {
		request = JSON.parse(body ?? 'null');
	} catch {
		throw new Error('a sealed stream API request: the app is not the end-to-end build');
	}
	if (typeof request !== 'object' || request === null || !('path' in request)) return undefined;
	const name = typeof request.path === 'string' ? request.path.split('/')[1] : undefined;
	return name === 'Light' || name === 'Nebula' || name === 'Polaris' ? name : undefined;
}

/**
 * Routes telescope's services for `context` (a browser context, or a page: Electron's windows,
 * whose context doesn't route); returns the function that releases a held provider.
 */
export async function routeStreamServices(
	context: Pick<BrowserContext, 'route'>,
	services: StreamServices
): Promise<(provider: ProviderName) => void> {
	const hostOrigin = services.hostOrigin ?? ((host: StreamHostName): string => `https://${host}`);
	const releases = new Map<ProviderName, () => void>();
	const held = new Map<ProviderName, Promise<void>>(
		(services.held ?? []).map((name) => [
			name,
			new Promise<void>((resolve) => releases.set(name, resolve))
		])
	);

	await context.route('https://api2.wing.st/**', async (route: Route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname;
		if (path === '/servers') {
			const servers = [
				{ name: 'Light', status: 'ok', '4k': true },
				{ name: 'Nebula', status: 'ok', '4k': false },
				{ name: 'Sirius', status: 'ok', '4k': false },
				{ name: 'Polaris', status: 'ok', '4k': false }
			];
			await route.fulfill({ json: { servers }, headers: CORS });
			return;
		}
		const provider = requestedProvider(request.postData());
		if (path !== '/g' || request.method() !== 'POST' || provider === undefined) {
			await route.fulfill({ status: 404, headers: CORS });
			return;
		}
		await held.get(provider);
		const { status, body } = providerReply(services.providers[provider], hostOrigin);
		await route.fulfill({ status, json: body, headers: CORS });
	});

	await context.route('https://subs2.wing.st/**', async (route: Route) => {
		const url = new URL(route.request().url());
		if (url.pathname === '/subtitles') {
			const subtitles = SUBTITLE_FILES.map(({ name, language, type }) => ({
				id: `https://subs2.wing.st/sub/${name}`,
				url: `https://subs2.wing.st/sub/${name}`,
				language,
				type,
				display: name,
				source: 'opensubs'
			}));
			await route.fulfill({ json: { total: subtitles.length, subtitles }, headers: CORS });
			return;
		}
		const file = SUBTITLE_FILES.find(({ name }) => url.pathname === `/sub/${name}`);
		if (file === undefined) {
			await route.fulfill({ status: 404, headers: CORS });
			return;
		}
		await route.fulfill({ body: file.type === 'srt' ? SRT : WEBVTT, headers: CORS });
	});

	for (const castle of ['https://api.hlowb.com/**', 'https://api.fstcy.com/**']) {
		await context.route(castle, async (route: Route) => {
			const url = new URL(route.request().url());
			// A security key, then no title for any search: Rigel finds nothing.
			const data = url.pathname.startsWith('/v0.1/system/getSecurityKey/')
				? 'ZkpBVG0qa2dmSg=='
				: { rows: [] };
			await route.fulfill({ json: { code: 200, msg: 'OK', data }, headers: CORS });
		});
	}

	await context.route('https://api.theintrodb.org/**', async (route: Route) => {
		const skipTimes = {
			intro: [{ start_ms: 5_000, end_ms: 40_000 }],
			credits: [{ start_ms: 7_200_000, end_ms: null }]
		};
		await route.fulfill({ json: skipTimes, headers: CORS });
	});

	return (provider) => {
		releases.get(provider)?.();
	};
}
