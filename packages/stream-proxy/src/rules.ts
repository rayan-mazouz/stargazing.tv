/**
 * The stream proxy's rules, as data: what both shells' proxies (desktop's `stream-proxy.ts`,
 * Android's `streams/`) accept, send, follow and pass back. `rules.json` is the one source; the
 * desktop shell reads it here, and Android's unit tests check every Kotlin constant against it.
 * Patterns are written for both JavaScript's and Java's regular expressions, and always match a
 * whole value ({@link wholeMatch}).
 * @module
 */

import rules from '../rules.json' with { type: 'json' };

/** An inclusive range of statuses. */
export interface StatusRange {
	readonly min: number;
	readonly max: number;
}

/** The stream proxy's rules: `rules.json`, described in this package's README. */
export interface StreamProxyRules {
	/** The proxy's path on the app's origin. */
	readonly path: string;
	/**
	 * The method of every request but `post`'s; any other is refused with
	 * `statuses.methodNotAllowed`.
	 */
	readonly method: string;
	/** The query's parameter naming the file's URL. */
	readonly queryParameter: string;
	/**
	 * The query's other parameter: the header set (`playbackHeaders`) the file's host needs, by
	 * its name. A request names both, each once, in any order, and nothing else.
	 */
	readonly headerSetParameter: string;
	readonly url: {
		/** The longest URL accepted, in UTF-16 code units. */
		readonly maxLength: number;
		/** The characters a URL may hold, each `%` starting an escape. */
		readonly characters: string;
		/** How every URL starts, in any case. */
		readonly prefix: string;
		/** The authority after the prefix: a host and an optional port, no credentials. */
		readonly authority: string;
		/** The highest port; the lowest is 1. */
		readonly maxPort: number;
		/** A redirect's reference that names its scheme, so is resolved against nothing. */
		readonly scheme: string;
	};
	readonly host: {
		/** The longest host, without its optional final dot. */
		readonly maxLength: number;
		readonly minLabels: number;
		/** Every label, lowercased. */
		readonly label: string;
		/** The last label, lowercased: it starts with a letter, so no IPv4 address passes. */
		readonly lastLabel: string;
		/** Last labels refused: names of the device itself. */
		readonly localNames: readonly string[];
	};
	readonly range: {
		/** The only request header the page may send. */
		readonly header: string;
		/** One byte range; its first bound, when both are there, is at most its last. */
		readonly pattern: string;
	};
	/**
	 * The repository path of telescope's playback header sets, by name: every request carries the
	 * set its query names, and a request naming none of them is refused.
	 */
	readonly playbackHeaders: string;
	/**
	 * The one request the proxy sends with a body, the only exception to `method` (the owner's
	 * decision): Moviez's stream request, a `POST` its API checks by `Origin`, which a page can't
	 * send. The page asks the proxy's path with this method, the query naming exactly `url` and
	 * `headerSet`, and a body matching `body`; anything else sent with this method is a bad
	 * request. The proxy sends the set's playback headers, `Accept-Encoding` and `contentType`,
	 * never follows a redirect (a bad gateway), and reads the answer whole, passing back only its
	 * status and `Content-Type`.
	 */
	readonly post: {
		readonly method: string;
		/** The only URL, matched exactly. */
		readonly url: string;
		/** The only header set. */
		readonly headerSet: string;
		/** The `Content-Type` sent with the body, whatever the page sent. */
		readonly contentType: string;
		/** The body: one JSON object holding Moviez's signed token, as UTF-8. */
		readonly body: string;
		/** The longest body read from the page, in bytes; a longer one is a bad request. */
		readonly maxBodyBytes: number;
		/** The longest answer read from the host, in bytes; a longer one is a bad gateway. */
		readonly maxResponseBytes: number;
	};
	/** The `Accept-Encoding` sent; a body with any other `Content-Encoding` is a bad gateway. */
	readonly encoding: string;
	readonly redirects: {
		/** The statuses followed to their `Location`; any other `3xx` is a bad gateway. */
		readonly statuses: readonly number[];
		/** Redirects followed for one request; one more is a bad gateway. */
		readonly max: number;
	};
	/** The host statuses passed back; any other is a bad gateway, as is `200` to a range. */
	readonly relayedStatuses: readonly StatusRange[];
	/** `Content-Type`, passed back as its media type (lowercased) and its charset, if valid. */
	readonly contentType: { readonly mediaType: string; readonly charset: string };
	/** The other headers passed back, each with its valid values. */
	readonly passedHeaders: Readonly<Record<string, string>>;
	readonly timeouts: {
		/**
		 * How long a host may take to answer each request (each redirect's included) with its
		 * status: DNS, the connection, TLS and a busy host's first byte fit well within it on a slow
		 * connection, and a stalled host's connection is freed soon after the page gave up on it
		 * (hls.js waits 10 s for a segment's first byte), before its retries use up the host's
		 * connections. Past it, `statuses.gatewayTimeout`.
		 */
		readonly responseMs: number;
		/**
		 * How long a body may receive nothing while the page reads it. A slow connection still
		 * brings a segment's bytes every few seconds, so this long a silence means the host stalled;
		 * the body then fails.
		 */
		readonly bodyIdleMs: number;
	};
	/** The statuses the proxy answers with itself. */
	readonly statuses: {
		readonly methodNotAllowed: number;
		readonly badRequest: number;
		readonly badGateway: number;
		readonly gatewayTimeout: number;
	};
}

/** The stream proxy's rules. */
export const STREAM_PROXY_RULES: StreamProxyRules = rules;

/**
 * The regular expression matching a whole value against `pattern`, one of the rules' patterns.
 *
 * @example
 * wholeMatch(STREAM_PROXY_RULES.range.pattern).exec('bytes=0-9'); // ['bytes=0-9', '0', '9']
 */
export function wholeMatch(pattern: string): RegExp {
	return new RegExp(`^(?:${pattern})$`, 'u');
}
