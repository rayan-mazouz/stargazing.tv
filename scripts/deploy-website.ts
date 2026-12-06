/**
 * Deploys the website (`app/build`) to Cloudflare Pages, production, and makes sure the setup
 * around it exists, so nothing is ever configured by hand in the dashboard: the Pages project,
 * the custom domain (the host of `PUBLIC_WEBSITE_ORIGIN` in `app/.env.production`) and its DNS
 * record. Every step is idempotent. Needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
 * (CI's secret and variable). Run through `just deploy`, after the build.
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

/** The website's host name, from the production configuration the build used. */
function websiteHost(): string {
	const configuration = readFileSync(new URL('../app/.env.production', import.meta.url), 'utf8');
	const match = /^PUBLIC_WEBSITE_ORIGIN=(.+)$/m.exec(configuration);
	if (match?.[1] === undefined)
		throw new Error('PUBLIC_WEBSITE_ORIGIN is missing from app/.env.production');
	return new URL(match[1].trim()).hostname;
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
			'app/build',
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

const host = websiteHost();
const subdomain = await ensureProject();
step(`Pages project ${PROJECT_NAME} (${subdomain})`);
uploadBuild();
await ensureCustomDomain(host);
await ensureDnsRecord(host, subdomain);
step(`Deployed to https://${host}`);
