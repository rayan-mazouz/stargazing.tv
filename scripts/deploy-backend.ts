/**
 * Deploys the backend Worker (`backend/wrangler.jsonc`, environment `production`), then makes sure
 * the zone that holds its host (`PUBLIC_BACKEND_ORIGIN` in `app/.env.production`) has the backend's
 * rate limiting rule (`backend-rate-limit-rule.ts`). Needs `CLOUDFLARE_API_TOKEN` and
 * `CLOUDFLARE_ACCOUNT_ID` (CI's secret and variable). Run through `just deploy`; with `--dry-run`,
 * Wrangler builds the Worker without uploading it and the rule is read, not written.
 * @module
 */

import { execFileSync } from 'node:child_process';
import { zoneId } from './cloudflare-api.ts';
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
await ensureBackendRateLimitRule(await zoneId(host), step, { dryRun });
