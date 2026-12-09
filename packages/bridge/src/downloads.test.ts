/**
 * Tests of the download messages' schemas: what the main process accepts from the page, and the
 * answers the app accepts from the shell.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import {
	chooseDownloadTargetMessageSchema,
	downloadAnswerSchema,
	finishDownloadFileMessageSchema,
	MAXIMUM_WRITE_BYTES,
	openDownloadFileMessageSchema,
	writeDownloadFileMessageSchema
} from './downloads.ts';

const TARGET = '0f8fad5b-d9cb-469f-a165-70867728950e';
const valid = (schema: v.GenericSchema, message: unknown): boolean =>
	v.safeParse(schema, message).success;

describe('download messages', () => {
	it('accept what the app sends', () => {
		expect(
			valid(chooseDownloadTargetMessageSchema, {
				type: 'chooseDownloadTarget',
				version: 0,
				baseName: 'Inception (2010)'
			})
		).toBe(true);
		expect(
			valid(openDownloadFileMessageSchema, {
				type: 'openDownloadFile',
				version: 0,
				target: TARGET,
				extension: 'ts'
			})
		).toBe(true);
		expect(
			valid(writeDownloadFileMessageSchema, {
				type: 'writeDownloadFile',
				version: 0,
				target: TARGET,
				offset: 0,
				bytes: new Uint8Array(MAXIMUM_WRITE_BYTES)
			})
		).toBe(true);
		expect(
			valid(finishDownloadFileMessageSchema, {
				type: 'finishDownloadFile',
				version: 0,
				target: TARGET,
				subtitles: { language: 'en', text: '1\r\n' }
			})
		).toBe(true);
	});

	it('refuse paths, unknown targets and extensions, oversized chunks, other versions', () => {
		const write = {
			type: 'writeDownloadFile',
			version: 0,
			target: TARGET,
			offset: 0,
			bytes: Uint8Array.of(1)
		};
		for (const message of [
			{ ...write, version: 1 },
			{ ...write, target: '../../etc' },
			{ ...write, offset: -1 },
			{ ...write, offset: 0.5 },
			{ ...write, bytes: [1, 2] },
			{ ...write, bytes: new Uint8Array(MAXIMUM_WRITE_BYTES + 1) },
			{ ...write, path: '/tmp/x' }
		]) {
			expect(
				valid(writeDownloadFileMessageSchema, message),
				JSON.stringify(Object.keys(message))
			).toBe(false);
		}
		for (const baseName of ['../escape', 'a/b', '', 'CON']) {
			expect(
				valid(chooseDownloadTargetMessageSchema, {
					type: 'chooseDownloadTarget',
					version: 0,
					baseName
				})
			).toBe(false);
		}
		expect(
			valid(openDownloadFileMessageSchema, {
				type: 'openDownloadFile',
				version: 0,
				target: TARGET,
				extension: 'exe'
			})
		).toBe(false);
		expect(
			valid(finishDownloadFileMessageSchema, {
				type: 'finishDownloadFile',
				version: 0,
				target: TARGET,
				subtitles: { language: '../en', text: '' }
			})
		).toBe(false);
	});

	it('accept only the answers the shell gives', () => {
		expect(valid(downloadAnswerSchema, { type: 'downloadDone', version: 0, value: TARGET })).toBe(
			true
		);
		expect(valid(downloadAnswerSchema, { type: 'downloadCancelled', version: 0 })).toBe(true);
		expect(valid(downloadAnswerSchema, { type: 'downloadFailed', version: 0, error: 'full' })).toBe(
			true
		);
		expect(valid(downloadAnswerSchema, { type: 'downloadFailed', version: 0, error: 'boom' })).toBe(
			false
		);
		expect(valid(downloadAnswerSchema, { type: 'downloadDone', version: 1 })).toBe(false);
	});
});
