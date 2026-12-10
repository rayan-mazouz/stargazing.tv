/**
 * Deploys the backend (`backend/wrangler.jsonc`, environment `production`). First, in the zone
 * that holds its host (`PUBLIC_BACKEND_ORIGIN` in `app/.env.production`), it checks no Worker has
 * the host as its custom domain and keeps the route's DNS record in place (`backend-domain.ts`),
 * so a host that isn't as it should be stops the deploy before the Worker changes; then it
 * deploys the Worker (its route, its Durable Objects), and keeps the backend's rate limiting rule
 * in place (`backend-rate-limit-rule.ts`). Needs `CLOUDFLARE_API_TOKEN` and
 * `CLOUDFLARE_ACCOUNT_ID` (CI's secret and variable). Run through `just deploy`; with
 * `--dry-run`, Wrangler builds the Worker without uploading it and the rest is read, not written.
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

const host = new URL(productionVariable('app', 'PUBLIC_BACKEND_ORIGIN')).hostname;
const zone = await zoneId(host);
await checkBackendHostFree(requiredEnvironment('CLOUDFLARE_ACCOUNT_ID'), host, cloudflare);
await ensureBackendDnsRecord(zone, host, { step, dryRun, call: cloudflare });
execFileSync(
	'pnpm',
	['exec', 'wrangler', 'deploy', '--env', 'production', ...(dryRun ? ['--dry-run'] : [])],
	{
		cwd: new URL('../backend/', import.meta.url),
		stdio: 'inherit',
		env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }
	}
);
await ensureBackendRateLimitRule(zone, step, { dryRun });
