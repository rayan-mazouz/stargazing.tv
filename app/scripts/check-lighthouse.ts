/**
 * Runs Lighthouse's mobile profile (simulated slow CPU and network, the project's performance
 * reference) on the production builds' key pages, and checks the performance and accessibility
 * scores against the budgets in `docs/architecture/performance.md`: the app's home and title
 * pages, as an installation past its welcome screen (`tests/welcome.ts`), with TMDB answered from
 * the recorded fixtures (`tests/tmdb-fixtures.ts`), and the
 * website's landing and download pages. Each page is measured several times and judged on its
 * median score, so one run slowed by a busy machine doesn't fail the check; the median of the
 * main metrics is printed with it.
 *
 * Each build is served by Vite's preview server and measured in Playwright's Chromium, started on
 * a debugging port of its own choosing (a fixed one may belong to another program); Playwright
 * connects to it too, to answer TMDB's requests. The app is served over HTTP/2, with a throwaway
 * self-signed certificate made at run time (`openssl`), which Chromium is told to accept: the
 * shells load it from local files, with no limit on connections, which HTTP/1.1's six connections
 * per origin would misrepresent. The website keeps HTTP/1.1, the stricter measure (Cloudflare
 * Pages serves it over HTTP/2 or HTTP/3). Run through `just full`, after the builds; with
 * page paths as arguments (`/`, `/movie/129`), it measures only those pages of the app. With
 * `LIGHTHOUSE_REPORTS` set to a folder, it saves every run's full report there, as JSON.
 * @module
 */

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import lighthouse from 'lighthouse';
import type { Result } from 'lighthouse';
import { chromium } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { routeTmdbFixtures } from '../tests/tmdb-fixtures.ts';
import { skipWelcome } from '../tests/welcome.ts';

/** Minimum scores, from 0 to 100, by Lighthouse category. Lowering one needs the owner's approval. */
interface MinimumScores {
	readonly performance: number;
	readonly accessibility: number;
}

/** A production build and its pages to measure. */
interface Site {
	readonly name: string;
	/** The project's directory, whose build Vite's preview server serves. */
	readonly directory: URL;
	/** Served over HTTP/2 (and so TLS), rather than HTTP/1.1. */
	readonly http2: boolean;
	readonly minimumScores: MinimumScores;
	readonly pages: readonly string[];
}

const SITES: readonly Site[] = [
	{
		name: 'app',
		directory: new URL('..', import.meta.url),
		http2: true,
		// A guard against regressions: the app is read from the device, not the network
		// (`docs/architecture/performance.md`).
		minimumScores: { performance: 60, accessibility: 100 },
		// Spirited Away: a title page with every section, from the recorded fixtures.
		pages: ['/', '/movie/129']
	},
	{
		name: 'website',
		directory: new URL('../../website/', import.meta.url),
		http2: false,
		minimumScores: { performance: 90, accessibility: 100 },
		pages: ['/', '/download']
	}
];

/** Where every run's report is saved, if anywhere. */
const reportFolder = process.env['LIGHTHOUSE_REPORTS'];

/** How many times each page is measured; the median of the runs is the one checked. Five, since
   a shared CI runner's runs for one page can swing 10 points apart (measured 60 to 73), and the
   median of three landed below the budget on a run the page itself passed. */
const RUNS_PER_PAGE = 5;

/** The metrics printed with each page's scores, by audit id. */
const METRICS = {
	LCP: 'largest-contentful-paint',
	TBT: 'total-blocking-time',
	CLS: 'cumulative-layout-shift',
	FCP: 'first-contentful-paint'
} as const;

/** The median of a non-empty list of numbers. */
function median(values: readonly number[]): number {
	const sorted = [...values].sort((first, second) => first - second);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] ?? 0;
	if (sorted.length % 2 === 1) return upper;
	return ((sorted[middle - 1] ?? 0) + upper) / 2;
}

async function waitFor<T>(
	check: () => Promise<T | undefined>,
	what: string,
	signal: AbortSignal
): Promise<T> {
	while (!signal.aborted) {
		const value = await check();
		if (value !== undefined) return value;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error(`${what} did not start`);
}

/** Starts a process in a group of its own, so stopping it stops what it started too. */
function startGroup(command: string, args: readonly string[]): ChildProcess {
	return spawn(command, args, { stdio: 'ignore', detached: true });
}

/** How long a stopped group has to exit before it is killed. */
const STOP_TIMEOUT_MS = 5000;

/** Sends `signal` to the group `child` leads. */
function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
	if (child.pid === undefined) return;
	try {
		process.kill(-child.pid, signal);
	} catch {
		// Already gone.
	}
}

/**
 * Stops the group `child` leads and waits for it to exit (killed past `STOP_TIMEOUT_MS`): Chromium
 * writes to its profile while it shuts down, so the profile can be removed only then.
 */
async function stopGroup(child: ChildProcess): Promise<void> {
	if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise<void>((resolve) => {
		child.once('exit', () => {
			resolve();
		});
	});
	signalGroup(child, 'SIGTERM');
	const timer = setTimeout(() => {
		signalGroup(child, 'SIGKILL');
	}, STOP_TIMEOUT_MS);
	await exited;
	clearTimeout(timer);
}

/** Lists the audits that lost points in any run, so a failure says what to look at. */
function reportFailingAudits(runs: readonly Result[]): void {
	// Which category each audit scores in, so the failure names the budget it broke.
	const categoryOf = new Map<string, string>();
	for (const run of runs) {
		for (const category of Object.values(run.categories)) {
			for (const reference of category.auditRefs) categoryOf.set(reference.id, category.title);
		}
	}
	const failing = new Map<string, string>();
	for (const run of runs) {
		for (const audit of Object.values(run.audits)) {
			const informative = ['informative', 'notApplicable', 'manual'].includes(
				audit.scoreDisplayMode
			);
			if (audit.score !== null && audit.score < 1 && !informative) {
				const nodes = auditElements(audit);
				failing.set(
					audit.id,
					`${categoryOf.get(audit.id) ?? '?'} / ${audit.title}${nodes.length > 0 ? `: ${nodes.join(' | ')}` : audit.displayValue ? `: ${audit.displayValue}` : ''}`
				);
			}
		}
	}
	for (const [id, what] of failing) process.stdout.write(`       ${id}: ${what}\n`);
}

/** The first page elements an audit's details name, when it flagged any. */
function auditElements(audit: Result['audits'][string]): readonly string[] {
	const details = audit.details;
	if (details === undefined || typeof details !== 'object' || Array.isArray(details)) return [];
	if (!('items' in details) || !Array.isArray(details.items)) return [];
	const items: readonly unknown[] = details.items;
	const selectors: string[] = [];
	for (const item of items.slice(0, 5)) {
		if (typeof item !== 'object' || item === null || !('node' in item)) continue;
		const node: unknown = item.node;
		if (typeof node !== 'object' || node === null || !('selector' in node)) continue;
		const selector: unknown = node.selector;
		if (typeof selector === 'string') selectors.push(selector);
	}
	return selectors;
}

/** Measures `path` of the site served at `origin`, and reports it; whether it met the budgets. */
async function measure(
	site: Site,
	origin: string,
	path: string,
	debuggingPort: number
): Promise<boolean> {
	const runs: Result[] = [];
	for (let run = 0; run < RUNS_PER_PAGE; run++) {
		const result = await lighthouse(`${origin}${path}`, {
			port: debuggingPort,
			onlyCategories: Object.keys(site.minimumScores),
			logLevel: 'error'
		});
		if (result === undefined) throw new Error(`Lighthouse returned nothing for ${path}`);
		if (result.lhr.runtimeError !== undefined) {
			throw new Error(`Lighthouse failed on ${path}: ${result.lhr.runtimeError.message}`);
		}
		runs.push(result.lhr);
		if (reportFolder !== undefined) {
			mkdirSync(reportFolder, { recursive: true });
			const name = `${site.name}${path.replaceAll('/', '-')}-${String(run + 1)}.json`;
			writeFileSync(join(reportFolder, name), JSON.stringify(result.lhr));
		}
	}
	const metrics = Object.entries(METRICS).map(([name, id]) => {
		const value = median(runs.map((run) => run.audits[id]?.numericValue ?? 0));
		return name === 'CLS'
			? `${name} ${value.toFixed(3)}`
			: `${name} ${String(Math.round(value))} ms`;
	});
	let passed = true;
	for (const [category, minimum] of Object.entries(site.minimumScores)) {
		const scores = runs.map((run) => Math.round((run.categories[category]?.score ?? 0) * 100));
		const score = median(scores);
		const ok = score >= minimum;
		passed &&= ok;
		process.stdout.write(
			`${ok ? 'ok  ' : 'LOW '} ${path} ${category}: ${String(score)}, median of ${scores.join(', ')} (minimum ${String(minimum)})${category === 'performance' ? `; ${metrics.join(', ')}` : ''}\n`
		);
		if (!ok) reportFailingAudits(runs);
	}
	return passed;
}

/**
 * A throwaway self-signed certificate for `localhost`, in `folder`. Chromium is told to accept any
 * certificate, so it is only there for TLS, which browsers require for HTTP/2.
 */
function selfSignedCertificate(folder: string): { key: Buffer; cert: Buffer } {
	const keyFile = join(folder, 'key.pem');
	const certificateFile = join(folder, 'certificate.pem');
	execFileSync(
		'openssl',
		[
			'req',
			'-x509',
			'-newkey',
			'ec',
			'-pkeyopt',
			'ec_paramgen_curve:prime256v1',
			'-nodes',
			'-days',
			'1',
			'-subj',
			'/CN=localhost',
			'-addext',
			'subjectAltName=DNS:localhost',
			'-keyout',
			keyFile,
			'-out',
			certificateFile
		],
		{ stdio: 'ignore' }
	);
	return { key: readFileSync(keyFile), cert: readFileSync(certificateFile) };
}

/** Serves `site`'s build and measures its pages in the browser at `debuggingPort`. */
async function measureSite(
	site: Site,
	pages: readonly string[],
	debuggingPort: number,
	temporaryFolder: string
) {
	const server: PreviewServer = await preview({
		root: fileURLToPath(site.directory),
		logLevel: 'error',
		preview: {
			port: 0,
			...(site.http2 ? { https: selfSignedCertificate(temporaryFolder) } : {})
		}
	});
	try {
		const origin = server.resolvedUrls?.local[0]?.replace(/\/$/, '');
		if (origin === undefined) throw new Error(`The ${site.name}'s preview server has no address`);
		process.stdout.write(`${site.name} (${site.http2 ? 'HTTP/2' : 'HTTP/1.1'}):\n`);
		let passed = true;
		for (const path of pages) passed = (await measure(site, origin, path, debuggingPort)) && passed;
		return passed;
	} finally {
		await server.close();
	}
}

const requestedPages = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), 'lighthouse-'));
// Lighthouse opens its own tabs: Chromium runs as a plain headless browser, on a debugging port
// it picks and writes to its profile, rather than as Playwright's, which refuses new targets.
const browser = startGroup(chromium.executablePath(), [
	'--headless',
	'--remote-debugging-port=0',
	`--user-data-dir=${profile}`,
	'--no-first-run',
	'--no-default-browser-check',
	// The app's preview server has a throwaway self-signed certificate.
	'--ignore-certificate-errors',
	'about:blank'
]);
let passed = true;
try {
	const portFile = join(profile, 'DevToolsActivePort');
	const debuggingPort = await waitFor(
		() => {
			if (!existsSync(portFile)) return Promise.resolve(undefined);
			const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
			return Promise.resolve(Number.isInteger(port) && port > 0 ? port : undefined);
		},
		'Chromium',
		AbortSignal.timeout(30_000)
	);
	const playwright = await chromium.connectOverCDP(`http://127.0.0.1:${String(debuggingPort)}`);
	try {
		const context = playwright.contexts()[0];
		if (context === undefined) throw new Error('Chromium has no browser context');
		await routeTmdbFixtures(context);
		// Lighthouse clears the storage before each run: every run would be a first start, measuring
		// the welcome screen over the page rather than the page.
		await skipWelcome(context);
		const sites =
			requestedPages.length > 0
				? SITES.filter((site) => site.name === 'app').map((site) => ({
						...site,
						pages: requestedPages
					}))
				: SITES;
		for (const site of sites)
			passed = (await measureSite(site, site.pages, debuggingPort, profile)) && passed;
	} finally {
		await playwright.close();
	}
} catch (error) {
	// A thrown run used to crash silently, its stack lost in the runner's log: say what died.
	process.stderr.write(
		`error: ${error instanceof Error ? error.message : String(error)}\n${error instanceof Error ? (error.stack ?? '') : ''}\n`
	);
	process.exitCode = 1;
} finally {
	await stopGroup(browser);
	// A child process of Chromium's may still let go of a file a moment after it exited.
	rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (!passed) process.exitCode = 1;
