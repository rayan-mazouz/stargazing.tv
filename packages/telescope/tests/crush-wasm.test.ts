/**
 * Tests of the bundled `crush.wasm`: its bytes match the recorded SHA-256, and it exports what
 * the sealer uses.
 * @module
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CRUSH_WASM_BASE64, CRUSH_WASM_SHA256 } from '../src/crush-wasm.ts';

describe('bundled crush.wasm', () => {
	it('matches its recorded SHA-256 and exports what the sealer uses', async () => {
		const bytes = Buffer.from(CRUSH_WASM_BASE64, 'base64');
		expect(createHash('sha256').update(bytes).digest('hex')).toBe(CRUSH_WASM_SHA256);
		const exports = WebAssembly.Module.exports(await WebAssembly.compile(bytes));
		expect(exports.map((entry) => entry.name)).toEqual(
			expect.arrayContaining(['memory', 'alloc', 'seal_request'])
		);
	});
});
