/**
 * Checks the JavaScript budgets of a production build (`docs/architecture/performance.md`):
 * the JavaScript the first screen loads (SvelteKit's entries, the root layout and the home page,
 * with everything they import statically), the largest chunk of our own, and hls.js's chunk (found
 * by the name the build gives it), all gzip-compressed. Reads the build's Vite manifest and the
 * route dictionary SvelteKit generates. Run through
 * `just full`, after the build; exits with an error when a budget is exceeded.
 * @module
 */

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { HLS_CHUNK_NAME } from './hls-chunk-name.ts';

/** The budgets, in KiB of gzip-compressed JavaScript. Raising one needs the owner's approval. */
const FIRST_SCREEN_BUDGET_KIB = 180;
const LARGEST_CHUNK_BUDGET_KIB = 62;
const HLS_CHUNK_BUDGET_KIB = 185;

const outputDirectory = new URL('../.svelte-kit/output/client/', import.meta.url);

interface ManifestChunk {
	readonly file: string;
	readonly name?: string;
	readonly imports?: readonly string[];
}

function readManifest(): ReadonlyMap<string, ManifestChunk> {
	const parsed: unknown = JSON.parse(
		readFileSync(new URL('.vite/manifest.json', outputDirectory), 'utf8')
	);
	if (typeof parsed !== 'object' || parsed === null) throw new Error('Unreadable Vite manifest');
	const chunks = new Map<string, ManifestChunk>();
	for (const [key, value] of Object.entries(parsed)) {
		if (!isManifestChunk(value)) throw new Error(`Unexpected manifest entry ${key}`);
		chunks.set(key, value);
	}
	return chunks;
}

function isManifestChunk(value: unknown): value is ManifestChunk {
	return (
		typeof value === 'object' &&
		value !== null &&
		'file' in value &&
		typeof value.file === 'string' &&
		(!('name' in value) || typeof value.name === 'string')
	);
}

/** The node number of the home page, from SvelteKit's generated route dictionary. */
function homePageNode(): number {
	const app = readFileSync(
		new URL('../.svelte-kit/generated/build/client-optimized/app.js', import.meta.url),
		'utf8'
	);
	const match = /"\/": \[(\d+)/.exec(app);
	if (match?.[1] === undefined)
		throw new Error('The home page is missing from the route dictionary');
	return Number(match[1]);
}

/** The manifest keys of the first screen's roots. */
function firstScreenRoots(manifest: ReadonlyMap<string, ManifestChunk>): string[] {
	const home = homePageNode();
	const suffixes = [
		'/runtime/client/entry.js',
		'/client-optimized/app.js',
		'/client-optimized/nodes/0.js',
		`/client-optimized/nodes/${String(home)}.js`
	];
	return suffixes.map((suffix) => {
		const key = [...manifest.keys()].find((candidate) => candidate.endsWith(suffix));
		if (key === undefined) throw new Error(`No chunk for ${suffix} in the manifest`);
		return key;
	});
}

/** Every file the roots load, following static imports only (dynamic ones load on demand). */
function staticClosure(
	manifest: ReadonlyMap<string, ManifestChunk>,
	roots: readonly string[]
): Set<string> {
	const files = new Set<string>();
	const pending = [...roots];
	const seen = new Set<string>();
	for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
		if (seen.has(key)) continue;
		seen.add(key);
		const chunk = manifest.get(key);
		if (chunk === undefined) throw new Error(`Missing manifest entry ${key}`);
		files.add(chunk.file);
		pending.push(...(chunk.imports ?? []));
	}
	return files;
}

function gzipKiB(file: string): number {
	return gzipSync(readFileSync(new URL(file, outputDirectory)), { level: 9 }).length / 1024;
}

function report(label: string, kib: number, budget: number): boolean {
	const withinBudget = kib <= budget;
	process.stdout.write(
		`${withinBudget ? 'ok  ' : 'OVER'} ${label}: ${kib.toFixed(1)} KiB gzip (budget ${String(budget)} KiB)\n`
	);
	return withinBudget;
}

/** The file of hls.js's chunk. */
function hlsChunkFile(manifest: ReadonlyMap<string, ManifestChunk>): string {
	const files = new Set(
		[...manifest.values()].filter((chunk) => chunk.name === HLS_CHUNK_NAME).map(({ file }) => file)
	);
	const [file, ...others] = files;
	if (file === undefined || others.length > 0) {
		throw new Error(`Expected one chunk named ${HLS_CHUNK_NAME}, found ${String(files.size)}`);
	}
	return file;
}

const manifest = readManifest();
const firstScreen = staticClosure(manifest, firstScreenRoots(manifest));
const firstScreenKiB = [...firstScreen].reduce((total, file) => total + gzipKiB(file), 0);
const hlsFile = hlsChunkFile(manifest);
const ownScripts = [...new Set([...manifest.values()].map((chunk) => chunk.file))].filter(
	(file) => file.endsWith('.js') && file !== hlsFile
);
const largest = ownScripts
	.map((file) => ({ file, kib: gzipKiB(file) }))
	.reduce((biggest, chunk) => (chunk.kib > biggest.kib ? chunk : biggest));

const passed = [
	report(
		`first screen (${String(firstScreen.size)} files)`,
		firstScreenKiB,
		FIRST_SCREEN_BUDGET_KIB
	),
	report(`largest chunk of our own (${largest.file})`, largest.kib, LARGEST_CHUNK_BUDGET_KIB),
	report(`hls.js (${hlsFile})`, gzipKiB(hlsFile), HLS_CHUNK_BUDGET_KIB)
].every(Boolean);
if (!passed) process.exitCode = 1;
