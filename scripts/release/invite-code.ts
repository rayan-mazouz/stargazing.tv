/**
 * Points the current invite code at the downloads (`just invite-code`, run by
 * `.github/workflows/invite-code.yml`): writes the pointer of `INVITE_CODE` in the bucket
 * (`invite/{SHA-256 of the normalized code}.json`, naming `DOWNLOAD_APP_PATH`; see
 * `packages/releases/src/invite-pointer.ts`), then deletes every other pointer, so only the
 * current code finds the downloads, and purges the pointers it changed from the edge cache.
 * Running it again changes nothing. Needs `INVITE_CODE`, `DOWNLOAD_APP_PATH`,
 * `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; prints none of them, nor a pointer's name.
 * @module
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseAppPath } from '@stargazing/releases/app-path';
import {
	INVITE_POINTER_FOLDER,
	invitePointer,
	invitePointerKey,
	normalizeInviteCode
} from '@stargazing/releases/invite-pointer';
import { requiredEnvironment } from '../cloudflare-api.ts';
import { productionVariable } from '../production-configuration.ts';
import { deleteObject, listKeys, purgeFromEdgeCache, putObject } from './bucket.ts';
import { maskAppPathInErrors } from './masked-errors.ts';

maskAppPathInErrors();

const origin = productionVariable('app', 'PUBLIC_DOWNLOAD_ORIGIN');

const code = normalizeInviteCode(requiredEnvironment('INVITE_CODE'));
if (code === undefined) {
	throw new Error(
		'INVITE_CODE is not an invite code: 8 to 64 letters and digits (spaces and dashes ignored)'
	);
}
const appPath = parseAppPath(requiredEnvironment('DOWNLOAD_APP_PATH'));
if (appPath === undefined) {
	throw new Error('DOWNLOAD_APP_PATH is not an app path (32 to 128 letters, digits, - or _)');
}

const key = await invitePointerKey(code);
const file = join(mkdtempSync(join(tmpdir(), 'stargazing-invite-')), 'pointer.json');
writeFileSync(file, `${JSON.stringify(invitePointer(appPath), null, '\t')}\n`);
await putObject(key, file, 'revalidate');
process.stdout.write("Wrote the current invite code's pointer\n");

const others = (await listKeys(`${INVITE_POINTER_FOLDER}/`)).filter((other) => other !== key);
for (const other of others) await deleteObject(other);
process.stdout.write(`Deleted ${String(others.length)} other pointers\n`);

await purgeFromEdgeCache(
	new URL(origin).hostname,
	[key, ...others].map((changed) => `${origin}/${changed}`)
);
process.stdout.write('Purged the pointers from the edge cache\n');
