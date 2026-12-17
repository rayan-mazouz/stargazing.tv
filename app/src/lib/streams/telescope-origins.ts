/**
 * The origins of the services telescope calls from the page: the stream API, the subtitle
 * service (its list and its files), TheIntroDB, and Castle's API (Rigel's; its `getVideo2` is a
 * `POST`, which the stream proxy doesn't forward, and it allows any origin). The content security
 * policy allows exactly these in `connect-src`; stream hosts, MegaPlay (Vega's pages and sources)
 * and KissKH's API (Capella's) included, are never called directly (the stream proxy is
 * same-origin). A test checks telescope's requests go nowhere else.
 * @module
 */

/** The stream API, which lists the providers and answers each one's lookup. */
export const STREAM_API_ORIGIN = 'https://api2.wing.st';

/** The subtitle service: its lists and the files it serves. */
export const SUBTITLE_SERVICE_ORIGIN = 'https://subs2.wing.st';

/** TheIntroDB, which serves the skip times. */
export const SKIP_TIMES_ORIGIN = 'https://api.theintrodb.org';

/** Castle's API, which Rigel asks: its two hosts, tried in turn. */
export const CASTLE_API_ORIGINS = ['https://api.hlowb.com', 'https://api.fstcy.com'] as const;

/** Every origin telescope calls from the page. */
export const TELESCOPE_ORIGINS = [
	STREAM_API_ORIGIN,
	SUBTITLE_SERVICE_ORIGIN,
	SKIP_TIMES_ORIGIN,
	...CASTLE_API_ORIGINS
] as const;
