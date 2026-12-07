/**
 * The envelope of every record the library stores: a format name and a version (AGENTS.md,
 * Formats), around the value. A reader accepts only its own format and the one version it
 * writes, and validates the value in full; anything else is a {@link StoredDataError}, which the
 * interface shows with an action to clear the data.
 * @module
 */

import * as v from 'valibot';
import { failure, success, type Result } from '#lib/result.ts';

/** Why a stored record couldn't be read. */
export type StoredDataError =
	/** Not a record of the expected format, or its value fails the format's schema. */
	| { readonly kind: 'invalid' }
	/** A record of the expected format, but of another version than this app's. */
	| { readonly kind: 'unsupportedVersion'; readonly found: number; readonly expected: number };

/** A stored record's format: its name, its version, and the schema of its value. */
export interface RecordFormat<Value> {
	readonly name: string;
	readonly version: number;
	readonly schema: v.GenericSchema<unknown, Value>;
}

const envelopeSchema = v.object({
	format: v.string(),
	version: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
	value: v.unknown()
});

/** The record that stores `value` in `format`. */
export function storedRecord<Value>(format: RecordFormat<Value>, value: Value): unknown {
	return { format: format.name, version: format.version, value };
}

/**
 * The value `record` stores in `format`, or why it can't be read: another format or a value its
 * schema refuses (`invalid`), or another version (`unsupportedVersion`, naming both).
 */
export function readStoredRecord<Value>(
	format: RecordFormat<Value>,
	record: unknown
): Result<Value, StoredDataError> {
	const envelope = v.safeParse(envelopeSchema, record);
	if (!envelope.success || envelope.output.format !== format.name) {
		return failure({ kind: 'invalid' });
	}
	if (envelope.output.version !== format.version) {
		return failure({
			kind: 'unsupportedVersion',
			found: envelope.output.version,
			expected: format.version
		});
	}
	const value = v.safeParse(format.schema, envelope.output.value);
	return value.success ? success(value.output) : failure({ kind: 'invalid' });
}
