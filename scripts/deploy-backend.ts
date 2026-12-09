/**
 * Deploys the backend Worker (`backend/wrangler.jsonc`, environment `production`: the Worker on
 * its route, its Durable Objects), then, in the zone that holds its host (`PUBLIC_BACKEND_ORIGIN`
 * in `app/.env.production`), checks no Worker has the host as its custom domain, keeps the
 * route's DNS record (`backend-domain.ts`) and the backend's rate limiting rule (`backend-rate-limit-rule.ts`)
 * in place. Needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (CI's secret and variable).
 * Run through `just deploy`; with `--dry-run`, Wrangler builds the Worker without uploading it and
 * the rest is read, not written.
 * @module
 */

import { execFileSync } from 'node:child_process';
import { cloudflare, requiredEnvironment, zoneId } from './cloudflare-api.ts';
import { checkBackendHostFree, ensureBackendDnsRecord } from './backend-domain.ts';
import { ensureBackendRateLimitRule } from './backend-rate-limit-rule.ts';
import { productionVariable } from './production-configuration.ts';

const dryRun = process.argv.includes('--dry-run');

function step(message: string): void {
	process.stdout.write(`${message}\n`);
}

execFileSync(
	'pnpm',
	['exec', 'wrangler', 'deploy', '--env', 'production', ...(dryRun ? ['--dry-run'] : [])],
	{
		cwd: new URL('../backend/', import.meta.url),
		stdio: 'inherit',
		env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }
	}
);
const host = new URL(productionVariable('app', 'PUBLIC_BACKEND_ORIGIN')).hostname;
const zone = await zoneId(host);
await checkBackendHostFree(requiredEnvironment('CLOUDFLARE_ACCOUNT_ID'), host, cloudflare);
await ensureBackendDnsRecord(zone, host, { step, dryRun, call: cloudflare });
await ensureBackendRateLimitRule(zone, step, { dryRun });
