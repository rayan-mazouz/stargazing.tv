/**
 * Builds the website (`website/`) with the latest release and deploys it to Cloudflare Pages,
 * production, making sure the setup around it exists, so nothing is ever configured by hand in
 * the dashboard: the Pages project, the custom domain (the host of `PUBLIC_WEBSITE_ORIGIN` in
 * `website/.env.production`) and its DNS record. Every step is idempotent. Needs
 * `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (CI's secret and variable). Run through
 * `just deploy`.
 *
 * The build reads the latest release's manifest from the releases repository itself (see
 * `website/src/lib/releases/github-release.ts`); before the first release, the download page says
 * the first release is coming.
 * @module
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { CloudflareApiError, cloudflare, requiredEnvironment } from './cloudflare-api.ts';

/** The Pages project; its default subdomain is `<name>.pages.dev` unless that is taken. */
const PROJECT_NAME = 'stargazing';
const PRODUCTION_BRANCH = 'main';
/** Cloudflare's error code for a Pages project that doesn't exist. */
const PROJECT_NOT_FOUND = 8000007;

const accountId = requiredEnvironment('CLOUDFLARE_ACCOUNT_ID');
const projectPath = `/accounts/${accountId}/pages/projects/${PROJECT_NAME}`;

function step(message: string): void {
	process.stdout.write(`${message}\n`);
}

/** A variable of the website's production configuration, `website/.env.production`. */
function productionVariable(name: string): string {
	const configuration = readFileSync(
		new URL('../website/.env.production', import.meta.url),
		'utf8'
	);
	const match = new RegExp(`^${name}=(.+)$`, 'm').exec(configuration);
	if (match?.[1] === undefined) throw new Error(`${name} is missing from website/.env.production`);
	return match[1].trim();
}

/**
 * Builds the website for production. Its build reads the latest release from the releases
 * repository on GitHub (never a manifest file), with CI's `GITHUB_TOKEN` when set, and fails
 * rather than deploy stale downloads.
 */
function buildWebsite(): void {
	const environment = { ...process.env };
	delete environment['RELEASE_MANIFEST'];
	execFileSync('pnpm', ['--dir', 'website', 'exec', 'vite', 'build'], {
		stdio: 'inherit',
		env: environment
	});
}

const projectSchema = v.object({ subdomain: v.string() });

/** The project's `pages.dev` host, creating the project first if it doesn't exist. */
async function ensureProject(): Promise<string> {
	try {
		return (await cloudflare(projectPath, projectSchema)).subdomain;
	} catch (error) {
		if (!(error instanceof CloudflareApiError) || !error.codes.includes(PROJECT_NOT_FOUND))
			throw error;
	}
	step(`Creating the Pages project ${PROJECT_NAME}`);
	const created = await cloudflare(`/accounts/${accountId}/pages/projects`, projectSchema, {
		method: 'POST',
		body: { name: PROJECT_NAME, production_branch: PRODUCTION_BRANCH }
	});
	return created.subdomain;
}

function uploadBuild(): void {
	const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
	execFileSync(
		'pnpm',
		[
			'exec',
			'wrangler',
			'pages',
			'deploy',
			'website/build',
			'--project-name',
			PROJECT_NAME,
			'--branch',
			PRODUCTION_BRANCH,
			'--commit-hash',
			commit,
			'--commit-dirty=false'
		],
		{ stdio: 'inherit' }
	);
}

async function ensureCustomDomain(host: string): Promise<void> {
	const domains = await cloudflare(
		`${projectPath}/domains`,
		v.array(v.object({ name: v.string(), status: v.string() }))
	);
	const existing = domains.find((domain) => domain.name === host);
	if (existing !== undefined) {
		step(`Custom domain ${host}: ${existing.status}`);
		return;
	}
	step(`Adding the custom domain ${host}`);
	await cloudflare(`${projectPath}/domains`, v.object({ name: v.string() }), {
		method: 'POST',
		body: { name: host }
	});
}

/**
 * Points `host` at the project with a proxied CNAME. Any other record already at that name is
 * left alone and reported, never replaced: it may be someone's.
 */
async function ensureDnsRecord(host: string, target: string): Promise<void> {
	const zones = await cloudflare(
		`/zones?name=${encodeURIComponent(host)}`,
		v.array(v.object({ id: v.string(), name: v.string() }))
	);
	const zone = zones.find((candidate) => candidate.name === host);
	if (zone === undefined) throw new Error(`The zone ${host} is not on this Cloudflare account`);
	const records = await cloudflare(
		`/zones/${zone.id}/dns_records?name=${encodeURIComponent(host)}`,
		v.array(v.object({ type: v.string(), content: v.string() }))
	);
	if (records.some((record) => record.type === 'CNAME' && record.content === target)) {
		step(`DNS: ${host} already points to ${target}`);
		return;
	}
	if (records.length > 0) {
		throw new Error(
			`DNS: ${host} has other records (${records.map((record) => record.type).join(', ')}); remove them, then deploy again`
		);
	}
	step(`DNS: pointing ${host} to ${target}`);
	await cloudflare(`/zones/${zone.id}/dns_records`, v.object({ id: v.string() }), {
		method: 'POST',
		body: { type: 'CNAME', name: host, content: target, proxied: true, ttl: 1 }
	});
}

const host = new URL(productionVariable('PUBLIC_WEBSITE_ORIGIN')).hostname;
buildWebsite();
const subdomain = await ensureProject();
step(`Pages project ${PROJECT_NAME} (${subdomain})`);
uploadBuild();
await ensureCustomDomain(host);
await ensureDnsRecord(host, subdomain);
step(`Deployed to https://${host}`);
