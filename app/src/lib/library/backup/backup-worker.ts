/**
 * The backup worker: parses and validates backup files off the main thread, so a full library's
 * file never holds up the interface (AGENTS.md, Performance). It receives `{ id, text }` and
 * answers `{ id, result }`, the text's summary or why it isn't a backup (`backup-summary.ts`).
 * Loaded by `backup-checker.ts` from the app's own files (`worker-src 'self'`).
 * @module
 */

import * as v from 'valibot';
import { summarizeBackup } from './backup-summary.ts';

const requestSchema = v.strictObject({
	id: v.pipe(v.number(), v.safeInteger()),
	text: v.string()
});

addEventListener('message', (event: MessageEvent<unknown>) => {
	const request = v.safeParse(requestSchema, event.data);
	if (!request.success) return;
	postMessage({ id: request.output.id, result: summarizeBackup(request.output.text) });
});
