/**
 * Live health check of the services telescope reads, run every day by Daily maintenance
 * (`.github/workflows/maintenance.yml`) and by hand with `just check-providers`. The unit tests
 * never call these services; this, with `update-crush-wasm.ts` and `update-anime-mapping.ts`, is
 * the one place that does.
 *
 * Looks up reference titles on every provider the site lists, verified or not, and on telescope's
 * own (Vega's for the anime ones, Rigel, Capella, and the French Betelgeuse, Deneb and Spica), and
 * prints a provider × title table (also added to the GitHub Actions job summary). Exits with code
 * 1 when something broke:
 * - a provider verdict of `judgeProviders` (`provider-health.ts`): a verified provider or one of
 *   telescope's own `outdated` (MegaPlay's sources or Castle's replies no longer decrypt, or a
 *   service changed its pages or replies), `blocked` (KissKH refusing its `kkey`) or missing
 *   every reference title, a verified provider no longer listed, a provider outside the
 *   verified list serving them, or a new provider;
 * - the provider list can't be read;
 * - a thumbnail index or chapter list a stream lists can't be read;
 * - a stream's codecs can't be read from its media (`probeVariant`);
 * - a stream's first segment isn't in the format its init segment says (the lookup reads only
 *   the init segment), unwrapping a PNG-wrapped segment no longer yields MPEG-TS, or choosing
 *   another of its muxed audio tracks (`selectMuxedAudio`) fails;
 * - a verified provider answers one of `PLACEHOLDER_CANDIDATES` with an `available` stream
 *   before its release date: a placeholder the library no longer recognises;
 * - subtitles or skip times stop coming back for a title known to have them.
 *
 * Daily maintenance runs it a second time a few minutes after a failure, and only the second
 * run's result counts, so a provider's short outage doesn't email the owner.
 *
 * Only warns (exit code 0) on a verified provider `failed` (usually a temporary outage), on
 * streams that start using encryption or byte ranges (downloads and probing may need work), on
 * an MP4 file's host answering a range request with the whole file, on
 * codecs that couldn't be read for a temporary reason, and on captions, thumbnails or chapters
 * that stop being listed or fetched. Only notes
 * (`::notice::`) when no provider currently answers a candidate with a placeholder, since that
 * depends on the providers, not on this library.
 *
 * @module
 */
import { appendFileSync } from 'node:fs';
import { errorMessage } from '../src/http.ts';
import {
	getChapters,
	getSkipTimes,
	getSubtitles,
	getThumbnails,
	PLAYBACK_HEADERS,
	probeVariant,
	selectMuxedAudio,
	unwrapSegment,
	type Media,
	type ProviderReport,
	type Result,
	type Stream
} from '../src/index.ts';
import { detectSegmentFormat, MEDIA_HEAD_LENGTH } from '../src/segments.ts';
import { fetchProviders, type Provider } from '../src/stream-api.ts';
import { OWN_PROVIDER_NAMES } from '../src/own-providers.ts';
import { VERIFIED_PROVIDERS, verifiedProviders } from '../src/verified-providers.ts';
import { judgeProviders } from './provider-health.ts';
import { lookUpReferenceTitle, REFERENCE_TITLES } from './reference-titles.ts';

/**
 * An announced title, and the date it comes out: TMDB's primary release date, its first cinema
 * release anywhere, from which the app shows it (and copies filmed in cinemas may appear).
 */
interface PlaceholderCandidate {
	readonly name: string;
	readonly media: Media;
	readonly releaseDate: string;
}

/**
 * The runtime candidates are looked up with. Every candidate is a feature film, whose runtime TMDB
 * often doesn't list before its release; any feature runs longer than this, so a trailer or a
 * "not out until …" clip is recognised as a placeholder.
 */
const CANDIDATE_RUNTIME_SECONDS = 90 * 60;

/**
 * Announced titles a provider may answer with a "not out until …"
 * placeholder before their release date (TMDB's primary one: a later date,
 * such as the US one, would take a copy filmed in a cinema abroad for a
 * placeholder the library missed, as Avengers: Doomsday's and Dune: Part
 * Three's were in December 2026, out abroad before the US). Providers make
 * placeholders for only a few titles: in December 2026, Nebula had one for
 * Avengers: Doomsday before its release and none for the others, nor for any
 * later title tried. Each one is looked up until its date; the check notes
 * when none gets a placeholder. To refresh the list, add announced titles
 * (the ones most awaited, a few weeks out, are the likeliest) with their TMDB
 * id and primary release date, and remove those whose date has passed.
 */
const PLACEHOLDER_CANDIDATES: readonly PlaceholderCandidate[] = [
	{
		name: 'Jumanji: Open World',
		media: { kind: 'movie', tmdbId: 1260649 },
		releaseDate: '2026-12-23'
	},
	{
		name: 'Sonic the Hedgehog 4',
		media: { kind: 'movie', tmdbId: 1401586 },
		releaseDate: '2027-03-11'
	},
	{
		name: 'Avengers: Secret Wars',
		media: { kind: 'movie', tmdbId: 1003598 },
		releaseDate: '2027-12-15'
	},
	{ name: 'Avatar 4', media: { kind: 'movie', tmdbId: 216527 }, releaseDate: '2029-12-19' },
	{ name: 'Avatar 5', media: { kind: 'movie', tmdbId: 393209 }, releaseDate: '2031-12-17' }
];

/**
 * Providers known to serve byte-range segments, which downloads and probing handle: Capella's HLS
 * and MP4 files, and Deneb's MP4 files, read as HLS in byte ranges.
 */
const BYTE_RANGE_PROVIDERS: readonly string[] = ['Capella', 'Deneb'];

/** The first byte of every MPEG-TS packet, and the length of a packet. */
const MPEG_TS_SYNC_BYTE = 0x47;
const MPEG_TS_PACKET_LENGTH = 188;

const errors: string[] = [];
const warnings: string[] = [];
const notices: string[] = [];

const listed = await fetchProviders(undefined);
if (!listed.ok) errors.push(`Provider list: ${listed.error.kind}: ${listed.error.message}`);
const listedProviders = listed.ok ? listed.value : [];

const reportsByTitle = await Promise.all(
	REFERENCE_TITLES.map(async (title) => ({
		title,
		reports: await collectReports(listedProviders, title)
	}))
);
const allReports = reportsByTitle.flatMap(({ reports }) => reports);
if (listed.ok) {
	const verdict = judgeProviders(
		listedProviders.map(({ name }) => name),
		allReports
	);
	errors.push(...verdict.errors);
	warnings.push(...verdict.warnings);
}

for (const report of allReports) {
	if (report.status !== 'available' || !isChecked(report.provider)) continue;
	checkDownloadFacts(report.stream);
	await checkRangeRequests(report.stream);
	await checkCodecs(report.stream);
	await checkFirstSegment(report.stream);
	await checkStreamFiles(report.stream);
}
checkKnownStreamFiles();
await checkPlaceholders(verifiedProviders(listedProviders));
await checkSubtitlesAndSkipTimes();

printTable();
for (const warning of new Set(warnings)) print(`::warning::${warning}`);
for (const notice of new Set(notices)) print(`::notice::${notice}`);
for (const error of new Set(errors)) print(`::error::${error}`);
process.exitCode = errors.length > 0 ? 1 : 0;

/** Whether `provider` is held to the verified providers' standard: verified, or telescope's own. */
function isChecked(provider: string): boolean {
	return VERIFIED_PROVIDERS.includes(provider) || OWN_PROVIDER_NAMES.includes(provider);
}

/** Every report for one title, of the given providers and of telescope's own that may have it. */
async function collectReports(
	providers: readonly Provider[],
	title: Parameters<typeof lookUpReferenceTitle>[1]
): Promise<ProviderReport[]> {
	const reports: ProviderReport[] = [];
	for await (const report of lookUpReferenceTitle(providers, title)) reports.push(report);
	return reports;
}

/** Downloads rely on what `Stream` reports; warn when a provider starts using what they may not handle yet. */
function checkDownloadFacts(stream: Stream): void {
	if (stream.encryption) {
		const method = stream.encryption.method;
		warnings.push(`${stream.provider} now encrypts segments (${method}): check downloads`);
	}
	if (stream.byteRangeSegments && !BYTE_RANGE_PROVIDERS.includes(stream.provider)) {
		warnings.push(`${stream.provider} now uses byte-range segments: check downloads and probing`);
	}
}

/**
 * An MP4 file is played by range requests of its fragments: warn when its host answers one with
 * the whole file (BlinkFlux's did now and then in December 2026), which a stream proxy refuses.
 */
async function checkRangeRequests(stream: Stream): Promise<void> {
	const [fragment] = stream.progressiveMp4?.fragments ?? [];
	if (fragment === undefined) return;
	const { offset, length } = fragment.byteRange;
	const range = `bytes=${String(offset)}-${String(offset + length - 1)}`;
	try {
		const response = await fetch(stream.url, {
			headers: { ...PLAYBACK_HEADERS[stream.headerSet], Range: range }
		});
		await response.body?.cancel();
		if (response.status !== 206) {
			const status = String(response.status);
			warnings.push(
				`${stream.provider} answers a range of its MP4 file with HTTP ${status}, not 206`
			);
		}
	} catch (error) {
		warnings.push(`${stream.provider}'s range requests not checked: ${errorMessage(error)}`);
	}
}

/**
 * The lookup reads the best variant's codecs from its media when its playlist declares none;
 * when they are still unknown, probing again says why.
 */
async function checkCodecs(stream: Stream): Promise<void> {
	const [best] = stream.variants;
	if (best === undefined || best.codecs !== undefined) return;
	const probed = await probeVariant(stream, best);
	if (probed.ok) {
		warnings.push(`${stream.provider}: codecs read only on a second try`);
	} else {
		const list = probed.error.kind === 'invalidResponse' ? errors : warnings;
		list.push(`${stream.provider}: can't read the codecs: ${probed.error.message}`);
	}
}

/**
 * Checks the best variant's first segment is in the format the lookup read from its init
 * segment (or from that segment itself), and that unwrapping a PNG-wrapped one, downloaded
 * whole, yields MPEG-TS.
 */
async function checkFirstSegment(stream: Stream): Promise<void> {
	try {
		const problem = await firstSegmentProblem(stream);
		if (problem !== undefined) errors.push(`${stream.provider}'s first segment: ${problem}`);
	} catch (error) {
		warnings.push(`${stream.provider}'s first segment not checked: ${errorMessage(error)}`);
	}
}

/**
 * What is wrong with a stream's first segment, or `undefined` when nothing is. An MP4 file has
 * none: the lookup read its index.
 */
async function firstSegmentProblem(stream: Stream): Promise<string | undefined> {
	if (stream.progressiveMp4 !== undefined) return undefined;
	const mediaPlaylistUrl = stream.variants[0]?.url ?? stream.url;
	const headers = PLAYBACK_HEADERS[stream.headerSet];
	const mediaPlaylist = await (await fetch(mediaPlaylistUrl, { headers })).text();
	const firstSegment = mediaPlaylist
		.split('\n')
		.map((line) => line.trim())
		.find((line) => line !== '' && !line.startsWith('#'));
	if (firstSegment === undefined) return 'media playlist lists no segments';
	const range = { Range: `bytes=0-${String(MEDIA_HEAD_LENGTH - 1)}` };
	const response = await fetch(new URL(firstSegment, mediaPlaylistUrl), {
		headers: stream.segmentsWrappedInPng ? headers : { ...headers, ...range }
	});
	const bytes = new Uint8Array(await response.arrayBuffer());
	const format = detectSegmentFormat(bytes);
	if (!format.ok) return format.reason;
	if (
		format.value.container !== stream.container ||
		format.value.wrappedInPng !== stream.segmentsWrappedInPng
	) {
		const found = `${format.value.container}${format.value.wrappedInPng ? ' in PNG' : ''}`;
		return `in ${found}, not as its init segment says`;
	}
	const [, second] = stream.muxedAudio;
	if (second !== undefined) {
		const selected = selectMuxedAudio(bytes, second.index);
		if (!selected.ok)
			return `choosing its audio track ${String(second.index)} broke: ${selected.error.message}`;
	}
	if (!stream.segmentsWrappedInPng) return undefined;
	const unwrapped = unwrapSegment(bytes);
	if (!unwrapped.ok) return `unwrapping broke: ${unwrapped.error.message}`;
	const packets = unwrapped.value;
	if (packets[0] !== MPEG_TS_SYNC_BYTE || packets[MPEG_TS_PACKET_LENGTH] !== MPEG_TS_SYNC_BYTE) {
		return 'unwrapping broke: unwrapped segment is not MPEG-TS';
	}
	return undefined;
}

/**
 * Reads the thumbnail index and chapters a stream lists, which must parse,
 * and fetches its first caption file, which must be WebVTT or SRT.
 */
async function checkStreamFiles(stream: Stream): Promise<void> {
	const files: readonly (readonly [
		string,
		string | undefined,
		(url: string) => Promise<Result<readonly unknown[]>>
	])[] = [
		['thumbnail index', stream.thumbnailsUrl, (url) => getThumbnails(url, stream)],
		['chapters', stream.chaptersUrl, (url) => getChapters(url, stream)]
	];
	for (const [what, url, read] of files) {
		if (url === undefined) continue;
		const result = await read(url);
		if (!result.ok) {
			const list = result.error.kind === 'invalidResponse' ? errors : warnings;
			list.push(`${stream.provider}'s ${what}: ${result.error.message}`);
		} else if (result.value.length === 0) {
			warnings.push(`${stream.provider}'s ${what} is empty`);
		}
	}

	const [caption] = stream.captions;
	if (caption === undefined) return;
	const name = `${stream.provider}'s caption ${caption.label}`;
	try {
		const response = await fetch(caption.url, { headers: PLAYBACK_HEADERS[stream.headerSet] });
		const start = (await response.text()).replace(/^\uFEFF/, '').slice(0, 10);
		const expected = caption.format === 'vtt' ? start.startsWith('WEBVTT') : /^\s*1\s/.test(start);
		if (!response.ok) warnings.push(`${name}: HTTP ${String(response.status)}`);
		else if (!expected) warnings.push(`${name} is not ${caption.format}`);
	} catch (error) {
		warnings.push(`${name}: ${errorMessage(error)}`);
	}
}

/** What the README says the providers list with their streams, checked on titles known to have it. */
function checkKnownStreamFiles(): void {
	const streamOf = (provider: string, title: string): Stream | undefined => {
		const report = reportsByTitle
			.find((entry) => entry.title.name === title)
			?.reports.find((entry) => entry.provider === provider);
		return report?.status === 'available' ? report.stream : undefined;
	};
	const light = streamOf('Light', 'Inception (movie)');
	if (light && (light.captions.length === 0 || !light.thumbnailsUrl || !light.chaptersUrl)) {
		warnings.push(
			'Light no longer lists captions, thumbnails and chapters for Inception: update the README'
		);
	}
	const vega = streamOf('Vega', 'One Piece S15E593 (anime)');
	if (vega && (vega.captions.length === 0 || !vega.thumbnailsUrl || !vega.skipTimes)) {
		warnings.push(
			'Vega no longer lists captions, thumbnails and skip times for One Piece: update the README'
		);
	}
	const rigel = streamOf('Rigel', 'Squid Game S1E1 (TV)');
	if (rigel && (rigel.muxedAudio.length < 2 || rigel.captions.length === 0)) {
		warnings.push(
			'Rigel no longer carries several audio tracks and captions for Squid Game S1E1: update the README'
		);
	}
	const capella = streamOf('Capella', 'Sweet Home S1E1 (TV)');
	if (capella?.captions.length === 0) {
		warnings.push('Capella no longer lists captions for Sweet Home S1E1: update the README');
	}
	const polaris = streamOf('Polaris', 'Breaking Bad S1E1 (TV)');
	if (polaris && polaris.captions.length < 10) {
		const count = String(polaris.captions.length);
		warnings.push(
			`Polaris lists ${count} captions for Breaking Bad S1E1, not dozens: update the README`
		);
	}
}

/**
 * Looks up every candidate not out yet on the verified providers. An
 * `available` stream before the release date is an error: a placeholder the
 * library no longer recognises (or, rarely, an early copy, which the app's
 * release-date rules hide).
 */
async function checkPlaceholders(providers: readonly Provider[]): Promise<void> {
	const today = new Date().toISOString().slice(0, 10);
	const candidates = PLACEHOLDER_CANDIDATES.filter((candidate) => today < candidate.releaseDate);
	let recognised = 0;
	for (const candidate of candidates) {
		const reports = await collectReports(providers, {
			media: candidate.media,
			runtimeSeconds: CANDIDATE_RUNTIME_SECONDS
		});
		for (const report of reports) {
			if (report.status === 'unreleased') recognised++;
			if (report.status === 'available') {
				const seconds = String(Math.round(report.stream.duration));
				errors.push(
					`${report.provider} answers ${candidate.name}, out on ${candidate.releaseDate}, with a ${seconds} s stream reported available`
				);
			}
		}
	}
	if (recognised === 0) {
		const count = String(candidates.length);
		notices.push(
			`No provider answers PLACEHOLDER_CANDIDATES with a placeholder now (${count} not out yet): placeholder detection is checked by its unit test only. Add announced titles to the list.`
		);
	}
}

/** Breaking Bad S1E1 has had both subtitles and skip times for years. */
async function checkSubtitlesAndSkipTimes(): Promise<void> {
	const media: Media = { kind: 'episode', tmdbId: 1396, season: 1, episode: 1 };
	const subtitles = await getSubtitles(media);
	if (!subtitles.ok) errors.push(`Subtitles: ${subtitles.error.kind}: ${subtitles.error.message}`);
	else if (subtitles.value.length === 0) errors.push('Subtitles: none found for Breaking Bad S1E1');

	const skipTimes = await getSkipTimes(media);
	if (skipTimes.ok) {
		if (skipTimes.value.intro.length === 0) {
			errors.push('Skip times: no intro found for Breaking Bad S1E1');
		}
	} else if (skipTimes.error.status === 403) {
		// TheIntroDB's Cloudflare blocks datacenter addresses such as GitHub's
		// runners. People's own connections aren't affected, so this can't fail the check.
		warnings.push("Skip times not checked: TheIntroDB refuses this machine's address (HTTP 403)");
	} else {
		errors.push(`Skip times: ${skipTimes.error.kind}: ${skipTimes.error.message}`);
	}
}

/** Prints the provider × title table, and adds it to the GitHub Actions job summary when running in CI. */
function printTable(): void {
	const describe = (report: ProviderReport | undefined): string => {
		if (!report) return '—';
		if (report.status !== 'available') return `${report.status}: ${report.reason}`;
		const { variants, container, segmentsWrappedInPng, audioRenditions } = report.stream;
		const best = variants[0];
		const size =
			best?.width === undefined || best.height === undefined
				? 'unknown size'
				: `${String(best.width)}×${String(best.height)}`;
		const frameRate = best?.frameRate === undefined ? '' : ` ${String(best.frameRate)} fps`;
		const quality = `${size}${frameRate}${best?.hdr === true ? ' HDR' : ''}`;
		const details = [
			best?.codecs ?? 'codecs unknown',
			container,
			segmentsWrappedInPng ? 'PNG-wrapped' : '',
			audioRenditions.length > 0 ? 'separate audio' : ''
		];
		return `✅ ${quality} (${details.filter((detail) => detail !== '').join(', ')})`;
	};
	const providers = [...new Set(allReports.map((report) => report.provider))].sort();
	const rows = providers.map((provider) => {
		const label = isChecked(provider) ? provider : `${provider} (not verified)`;
		const cells = reportsByTitle.map(({ reports }) =>
			describe(reports.find((report) => report.provider === provider))
		);
		return `| ${label} | ${cells.join(' | ')} |`;
	});
	const table = [
		`| Provider | ${REFERENCE_TITLES.map((title) => title.name).join(' | ')} |`,
		`|---|${REFERENCE_TITLES.map(() => '---').join('|')}|`,
		...rows
	].join('\n');

	print(table);
	const summaryPath = process.env['GITHUB_STEP_SUMMARY'];
	if (summaryPath !== undefined && summaryPath !== '') {
		const outcome =
			errors.length > 0 ? `❌ ${String(errors.length)} problem(s)` : '✅ All providers healthy';
		appendFileSync(summaryPath, `## Provider health: ${outcome}\n\n${table}\n`);
	}
}

/** Writes a line to the standard output. */
function print(line: string): void {
	process.stdout.write(`${line}\n`);
}
