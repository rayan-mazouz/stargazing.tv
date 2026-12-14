/**
 * The origins of the services telescope calls from the page: the stream API, the subtitle
 * service (its list and its files), TheIntroDB and MegaPlay's sources (Vega's). The content
 * security policy allows exactly these in `connect-src`; stream hosts, MegaPlay's embed pages
 * included, are never called directly (the stream proxy is same-origin). A test checks
 * telescope's requests go nowhere else.
 * @module
 */

/** The stream API, which lists the providers and answers each one's lookup. */
export const STREAM_API_ORIGIN = 'https://api2.wing.st';

/** The subtitle service: its lists and the files it serves. */
export const SUBTITLE_SERVICE_ORIGIN = 'https://subs2.wing.st';

/** TheIntroDB, which serves the skip times. */
export const SKIP_TIMES_ORIGIN = 'https://api.theintrodb.org';

/** MegaPlay, whose sources give Vega's playlists (its embed pages go through the stream proxy). */
export const MEGAPLAY_ORIGIN = 'https://megaplay.buzz';

/** Every origin telescope calls from the page. */
export const TELESCOPE_ORIGINS = [
	STREAM_API_ORIGIN,
	SUBTITLE_SERVICE_ORIGIN,
	SKIP_TIMES_ORIGIN,
	MEGAPLAY_ORIGIN
] as const;
