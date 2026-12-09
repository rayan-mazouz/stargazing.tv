/**
 * Runs Lighthouse's mobile profile (simulated slow CPU and network, the project's performance
 * reference) on the production builds' key pages, and checks the performance and accessibility
 * scores against the budgets in `docs/architecture/performance.md`: the app's home and title
 * pages, with TMDB answered from the recorded fixtures (`tests/tmdb-fixtures.ts`), and the
 * website's landing and download pages. Each page is measured several times and judged on its
 * median score, so one run slowed by a busy machine doesn't fail the check; the median of the
 * main metrics is printed with it.
 *
 * Each build is served by `vite preview` and measured in Playwright's Chromium, started on a
 * debugging port of its own choosing (a fixed one may belong to another program); Playwright
 * connects to it too, to answer TMDB's requests. Run through `just full`, after the builds; with
 * page paths as arguments (`/`, `/movie/129`), it measures only those pages of the app. With
 * `LIGHTHOUSE_REPORTS` set to a folder, it saves every run's full report there, as JSON.
 * @module
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import lighthouse from 'lighthouse';
import type { Result } from 'lighthouse';
import { chromium } from 'playwright';
import { routeTmdbFixtures } from '../tests/tmdb-fixtures.ts';

/** The minimum scores, from 0 to 1. Lowering one needs the owner's approval. */
const MINIMUM_SCORES = { performance: 0.9, accessibility: 1 } as const;

/** A production build and its pages to measure. */
interface Site {
	readonly name: string;
	/** The project's directory, where `vite preview` serves its build. */
	readonly directory: URL;
	readonly pages: readonly string[];
}

const SITES: readonly Site[] = [
	{
		name: 'app',
		directory: new URL('..', import.meta.url),
		// Spirited Away: a title page with every section, from the recorded fixtures.
		pages: ['/', '/movie/129']
	},
	{
		name: 'website',
		directory: new URL('../../website/', import.meta.url),
		pages: ['/', '/download']
	}
];

/** Where every run's report is saved, if anywhere. */
const reportFolder = process.env['LIGHTHOUSE_REPORTS'];

/** How many times each page is measured; the median of the runs is the one checked. */
const RUNS_PER_PAGE = 3;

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

/** A port free at the moment, for `vite preview`. */
async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() => {
				if (typeof address === 'object' && address !== null) resolve(address.port);
				else reject(new Error('No port to listen on'));
			});
		});
	});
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
function startGroup(command: string, args: readonly string[], cwd?: URL): ChildProcess {
	return spawn(command, args, {
		stdio: 'ignore',
		detached: true,
		...(cwd === undefined ? {} : { cwd: fileURLToPath(cwd) })
	});
}

function stopGroup(child: ChildProcess): void {
	if (child.pid === undefined || child.exitCode !== null) return;
	try {
		process.kill(-child.pid);
	} catch {
		// Already gone.
	}
}

/** Lists the audits that lost points in any run, so a failure says what to look at. */
function reportFailingAudits(runs: readonly Result[]): void {
	const failing = new Map<string, string>();
	for (const run of runs) {
		for (const audit of Object.values(run.audits)) {
			const informative = ['informative', 'notApplicable', 'manual'].includes(
				audit.scoreDisplayMode
			);
			if (audit.score !== null && audit.score < 1 && !informative) {
				failing.set(
					audit.id,
					`${audit.title}${audit.displayValue ? `: ${audit.displayValue}` : ''}`
				);
			}
		}
	}
	for (const [id, title] of failing) process.stdout.write(`       ${id}: ${title}\n`);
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
			onlyCategories: Object.keys(MINIMUM_SCORES),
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
	for (const [category, minimum] of Object.entries(MINIMUM_SCORES)) {
		const scores = runs.map((run) => Math.round((run.categories[category]?.score ?? 0) * 100));
		const score = median(scores);
		const ok = score >= minimum * 100;
		passed &&= ok;
		process.stdout.write(
			`${ok ? 'ok  ' : 'LOW '} ${path} ${category}: ${String(score)}, median of ${scores.join(', ')} (minimum ${String(minimum * 100)})${category === 'performance' ? `; ${metrics.join(', ')}` : ''}\n`
		);
		if (!ok) reportFailingAudits(runs);
	}
	return passed;
}

/** Serves `site`'s build and measures its pages in the browser at `debuggingPort`. */
async function measureSite(site: Site, pages: readonly string[], debuggingPort: number) {
	const port = await freePort();
	const origin = `http://localhost:${String(port)}`;
	const preview = startGroup(
		'pnpm',
		['exec', 'vite', 'preview', '--port', String(port), '--strictPort'],
		site.directory
	);
	try {
		await waitFor(
			async () => {
				try {
					return (await fetch(origin)).ok ? true : undefined;
				} catch {
					return undefined;
				}
			},
			`vite preview of the ${site.name}`,
			AbortSignal.timeout(60_000)
		);
		process.stdout.write(`${site.name}:\n`);
		let passed = true;
		for (const path of pages) passed = (await measure(site, origin, path, debuggingPort)) && passed;
		return passed;
	} finally {
		stopGroup(preview);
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
		const sites =
			requestedPages.length > 0
				? SITES.filter((site) => site.name === 'app').map((site) => ({
						...site,
						pages: requestedPages
					}))
				: SITES;
		for (const site of sites)
			passed = (await measureSite(site, site.pages, debuggingPort)) && passed;
	} finally {
		await playwright.close();
	}
} finally {
	stopGroup(browser);
	rmSync(profile, { recursive: true, force: true });
}
if (!passed) process.exitCode = 1;
