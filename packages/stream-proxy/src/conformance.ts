/**
 * The stream proxy's conformance cases (`conformance.json`): requests to the proxy, how the stream
 * hosts behave, and what the page must get back. Both shells run every case against their real
 * proxy: desktop's Vitest tests through this module, Android's JVM tests by reading the file. A
 * case's defaults (method `GET`, no headers, no body, no hosts asked) are part of the format, so
 * both readers apply them.
 * @module
 */

import * as v from 'valibot';
import cases from '../conformance.json' with { type: 'json' };

const headersSchema = v.optional(v.record(v.string(), v.string()), {});
const statusSchema = v.pipe(v.number(), v.integer(), v.minValue(100), v.maxValue(599));

/**
 * How a stream host behaves for one request: it answers (a redirect is an answer with a redirect
 * status and a `Location`), answers and then stalls in the middle of the body, never answers, or
 * can't be reached.
 */
const hostSchema = v.variant('kind', [
	v.strictObject({
		kind: v.literal('answer'),
		status: statusSchema,
		headers: headersSchema,
		body: v.optional(v.string(), '')
	}),
	v.strictObject({
		kind: v.literal('stalledBody'),
		status: statusSchema,
		headers: headersSchema,
		body: v.optional(v.string(), '')
	}),
	v.strictObject({ kind: v.literal('silent') }),
	v.strictObject({ kind: v.literal('unreachable') })
]);

/** The schema of one conformance case. */
export const conformanceCaseSchema = v.strictObject({
	/** What the case checks, unique among the cases. */
	name: v.pipe(v.string(), v.nonEmpty()),
	request: v.strictObject({
		method: v.optional(v.string(), 'GET'),
		/**
		 * The file's URL, sent as the `url` parameter beside `headerSet` as the `headers` one, both
		 * encoded with `encodeURIComponent`.
		 */
		url: v.optional(v.string()),
		/** The raw query instead (`url` absent); with neither, the request has no query. */
		query: v.optional(v.string()),
		/**
		 * The header set the request names (in its query, for a raw one), whose playback headers
		 * every request asked carries.
		 */
		headerSet: v.optional(v.string(), 'cinejoy'),
		/** The page's request headers. */
		headers: headersSchema,
		/**
		 * The page's body, sent only with the rules' `post.method`. Such a case names its URL with
		 * `url`, never a raw `query`: Android's plugin takes the URL and the set apart.
		 */
		body: v.optional(v.string())
	}),
	/** How each host asked behaves, in order: the first request's, then each redirect's. */
	hosts: v.optional(v.array(hostSchema), []),
	expect: v.strictObject({
		/** The status the page gets. */
		status: statusSchema,
		/** The URLs asked of hosts, in order; none when the proxy refuses the request itself. */
		asked: v.optional(v.array(v.string()), []),
		/**
		 * The `Range` sent with every request asked. Besides it, every request carries exactly the
		 * playback headers of the request's header set and `Accept-Encoding` (the rules'
		 * `encoding`), and a `POST` the rules' `post.contentType` and the page's body.
		 */
		range: v.optional(v.string()),
		/** The response headers the page gets, named as in the rules. */
		passed: headersSchema,
		/** The body the page reads to its end; unchecked when absent. */
		body: v.optional(v.string()),
		/** Whether reading the body fails after its first bytes (a host that stalled). */
		bodyFails: v.optional(v.boolean(), false)
	})
});

/** One conformance case, its defaults applied. */
export type ConformanceCase = v.InferOutput<typeof conformanceCaseSchema>;

/** How a stream host behaves for one request. */
export type ConformanceHost = ConformanceCase['hosts'][number];

/** Every conformance case. Throws when `conformance.json` breaks its schema: a bug in the file. */
export const CONFORMANCE_CASES: readonly ConformanceCase[] = v.parse(
	v.array(conformanceCaseSchema),
	cases
);

/** The query a case's request carries, or `undefined` for none. */
export function caseQuery(request: ConformanceCase['request']): string | undefined {
	if (request.url === undefined) return request.query;
	return `url=${encodeURIComponent(request.url)}&headers=${encodeURIComponent(request.headerSet)}`;
}
