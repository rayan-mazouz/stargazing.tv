/**
 * Builds the website (`website/`) with the latest release and deploys it to Cloudflare Pages,
 * production, making sure the setup around it exists, so nothing is ever configured by hand in
 * the dashboard: the download bucket and its custom domain (the host of `PUBLIC_DOWNLOAD_ORIGIN`,
 * see `download-bucket.ts`), the Pages project, its custom domain (the host of
 * `PUBLIC_WEBSITE_ORIGIN`) and its DNS record, both hosts read from `website/.env.production`.
 * Every step is idempotent. Needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (CI's
 * secret and variable). Run through `just deploy`.
 *
 * The build reads the latest release's manifest from the download bucket (see
 * `website/src/lib/releases/published-release.ts`); before the first release, the download page
 * says the first release is coming.
 * @module
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { CloudflareApiError, cloudflare, requiredEnvironment, zoneId } from './cloudflare-api.ts';
import { ensureDownloadBucket } from './download-bucket.ts';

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
 * Builds the website for production. Its build reads the latest release from the download
 * bucket (never a manifest file), and fails rather than deploy stale downloads.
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
	const zone = await zoneId(host);
	const records = await cloudflare(
		`/zones/${zone}/dns_records?name=${encodeURIComponent(host)}`,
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
	await cloudflare(`/zones/${zone}/dns_records`, v.object({ id: v.string() }), {
		method: 'POST',
		body: { type: 'CNAME', name: host, content: target, proxied: true, ttl: 1 }
	});
}

const host = new URL(productionVariable('PUBLIC_WEBSITE_ORIGIN')).hostname;
const downloadHost = new URL(productionVariable('PUBLIC_DOWNLOAD_ORIGIN')).hostname;
await ensureDownloadBucket(accountId, downloadHost, await zoneId(downloadHost), step);
buildWebsite();
const subdomain = await ensureProject();
step(`Pages project ${PROJECT_NAME} (${subdomain})`);
uploadBuild();
await ensureCustomDomain(host);
await ensureDnsRecord(host, subdomain);
step(`Deployed to https://${host}`);
