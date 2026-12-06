/**
 * Runs Lighthouse's mobile profile (simulated slow CPU and network, the project's performance
 * reference) on the production build's key pages, and checks the performance and accessibility
 * scores against the budgets in `docs/architecture/performance.md`. Each page is measured
 * several times and judged on its median score, so one run slowed by a busy machine doesn't
 * fail the check. Serves the build with
 * `vite preview` and drives Playwright's Chromium. Run through `just full`, after the build.
 * @module
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import lighthouse from 'lighthouse';
import type { Result } from 'lighthouse';
import { chromium } from 'playwright';

/** The minimum scores, from 0 to 1. Lowering one needs the owner's approval. */
const MINIMUM_SCORES = { performance: 0.9, accessibility: 1 } as const;

/** The pages measured, by path. The title page joins once it exists. */
const PAGES = ['/'] as const;

/** How many times each page is measured; the median score of the runs is the one checked. */
const RUNS_PER_PAGE = 3;

const PREVIEW_PORT = 4174;
const DEBUGGING_PORT = 9333;
const origin = `http://localhost:${String(PREVIEW_PORT)}`;

/** The median of a non-empty list of scores. */
function median(scores: readonly number[]): number {
	const sorted = [...scores].sort((first, second) => first - second);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle] ?? 0;
	if (sorted.length % 2 === 1) return upper;
	return ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/** Lists the audits that lost points in any run, so a failure says what to look at. */
function reportFailingAudits(runs: readonly Result[]): void {
	const failing = new Set<string>();
	for (const run of runs) {
		for (const audit of Object.values(run.audits)) {
			if (audit.score !== null && audit.score < 1 && audit.scoreDisplayMode !== 'informative') {
				failing.add(`${audit.id}: ${audit.title}`);
			}
		}
	}
	for (const audit of failing) process.stdout.write(`       ${audit}\n`);
}

async function waitForServer(signal: AbortSignal): Promise<void> {
	while (!signal.aborted) {
		try {
			const response = await fetch(origin, { signal });
			if (response.ok) return;
		} catch {
			// Not listening yet.
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error('vite preview did not start');
}

const preview = spawn(
	'pnpm',
	['exec', 'vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'],
	{ stdio: 'ignore', cwd: fileURLToPath(new URL('..', import.meta.url)) }
);
const browser = await chromium.launch({
	args: [`--remote-debugging-port=${String(DEBUGGING_PORT)}`]
});
let passed = true;
try {
	await waitForServer(AbortSignal.timeout(30_000));
	for (const path of PAGES) {
		const runs: Result[] = [];
		for (let run = 0; run < RUNS_PER_PAGE; run++) {
			const result = await lighthouse(`${origin}${path}`, {
				port: DEBUGGING_PORT,
				onlyCategories: Object.keys(MINIMUM_SCORES),
				logLevel: 'error'
			});
			if (result === undefined) throw new Error(`Lighthouse returned nothing for ${path}`);
			runs.push(result.lhr);
		}
		for (const [category, minimum] of Object.entries(MINIMUM_SCORES)) {
			const scores = runs.map((run) => run.categories[category]?.score ?? 0);
			const score = median(scores);
			const ok = score >= minimum;
			passed &&= ok;
			process.stdout.write(
				`${ok ? 'ok  ' : 'LOW '} ${path} ${category}: ${String(Math.round(score * 100))}, median of ${scores.map((value) => String(Math.round(value * 100))).join(', ')} (minimum ${String(minimum * 100)})\n`
			);
			if (!ok) reportFailingAudits(runs);
		}
	}
} finally {
	await browser.close();
	preview.kill();
}
if (!passed) process.exitCode = 1;
