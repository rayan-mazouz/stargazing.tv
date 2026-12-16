/**
 * Tests of the search model file: quantizing rows, and reading a file the writer made, or one
 * whose format name, version or length is wrong.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { parseSearchModel } from './search-model-reader.ts';
import { encodeSearchModel, quantizeRows } from './search-model-writer.ts';

describe('quantizeRows', () => {
	it('scales each row by its largest magnitude over 127, and keeps a row of zeros at 0', () => {
		const { scales, matrix } = quantizeRows(Float32Array.of(254, -100, 0, 0, -12.7, 3), 2);
		expect(scales[0]).toBe(2);
		expect(scales[1]).toBe(0);
		expect(scales[2]).toBeCloseTo(0.1, 6);
		expect([...matrix]).toEqual([127, -50, 0, 0, -127, 30]);
	});
});

const GOOD_MODEL = {
	tokens: ['[UNK]', 'cat', 'dög'],
	dimensions: 2,
	quantized: { scales: Float32Array.of(0, 0.5, 0.25), matrix: Int8Array.of(0, 0, 2, -4, 127, 1) }
};

function goodFile(): Uint8Array<ArrayBuffer> {
	return encodeSearchModel(GOOD_MODEL.tokens, GOOD_MODEL.dimensions, GOOD_MODEL.quantized);
}

/** A file holding `header` as its JSON header, followed by `body`. */
function fileWithHeader(header: unknown, body = new Uint8Array()): ArrayBuffer {
	const headerBytes = new TextEncoder().encode(JSON.stringify(header));
	const file = new Uint8Array(4 + headerBytes.length + body.length);
	new DataView(file.buffer).setUint32(0, headerBytes.length, true);
	file.set(headerBytes, 4);
	file.set(body, 4 + headerBytes.length);
	return file.buffer;
}

describe('parseSearchModel', () => {
	it('reads back what the writer wrote', () => {
		const result = parseSearchModel(goodFile().buffer);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const { dimensions, vocabulary, scales, matrix } = result.value;
		expect(dimensions).toBe(2);
		expect([...vocabulary]).toEqual([
			['[UNK]', 0],
			['cat', 1],
			['dög', 2]
		]);
		expect([...scales]).toEqual([0, 0.5, 0.25]);
		expect([...matrix]).toEqual([0, 0, 2, -4, 127, 1]);
	});

	it('refuses a file of another format', () => {
		const result = parseSearchModel(fileWithHeader({ format: 'something-else', version: 0 }));
		expect(result).toEqual({ ok: false, error: 'the file is not a search model' });
	});

	it('refuses another version, naming both', () => {
		const result = parseSearchModel(
			fileWithHeader({ format: 'stargazing-search-model', version: 1 })
		);
		expect(result).toEqual({
			ok: false,
			error: 'the search model is version 1, and this app reads version 0'
		});
	});

	it('refuses a truncated file', () => {
		const file = goodFile();
		expect(parseSearchModel(file.buffer.slice(0, file.length - 1))).toEqual({
			ok: false,
			error: 'a section ends past the end of the file'
		});
		expect(parseSearchModel(file.buffer.slice(0, 10))).toEqual({
			ok: false,
			error: 'the file ends inside its header'
		});
		expect(parseSearchModel(file.buffer.slice(0, 2))).toEqual({
			ok: false,
			error: 'the file is shorter than its header'
		});
	});

	it('refuses sections that do not match the token count', () => {
		const sections = {
			vocabulary: { offset: 0, length: 0 },
			scales: { offset: 0, length: 4 },
			matrix: { offset: 0, length: 2 }
		};
		const header = {
			format: 'stargazing-search-model',
			version: 0,
			dimensions: 2,
			tokenCount: 2,
			sections
		};
		expect(parseSearchModel(fileWithHeader(header, new Uint8Array(16)))).toEqual({
			ok: false,
			error: 'the scales do not match the token count'
		});
	});

	it('refuses a vocabulary with a repeated token', () => {
		const file = encodeSearchModel(['cat', 'cat'], 1, {
			scales: Float32Array.of(1, 1),
			matrix: Int8Array.of(1, 1)
		});
		expect(parseSearchModel(file.buffer)).toEqual({
			ok: false,
			error: 'the vocabulary holds an empty or repeated token'
		});
	});
});
