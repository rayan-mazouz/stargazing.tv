/**
 * Tests that every language's message catalog matches the English one: the same messages, each
 * with the same parameters, and plural or other variants with the same declarations, selectors
 * and cases. A missing message would silently show in English; a renamed parameter would show
 * its name.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import english from '../../../messages/en.json' with { type: 'json' };
import french from '../../../messages/fr.json' with { type: 'json' };

/** A message with variants, as the inlang message format writes it. */
const variantsSchema = v.strictObject({
	declarations: v.array(v.string()),
	selectors: v.array(v.string()),
	match: v.record(v.string(), v.string())
});

const messageSchema = v.union([v.string(), v.array(variantsSchema)]);

/** The parameters a message's text names, such as `{count}`, sorted. */
function parametersOf(text: string): readonly string[] {
	return [...text.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1] ?? '').sort();
}

/**
 * What must be the same in every language: for a plain message, its parameters; for a message
 * with variants, its declarations, its selectors, and each case's parameters.
 */
function shapeOf(message: unknown): unknown {
	const parsed = v.parse(messageSchema, message);
	if (typeof parsed === 'string') return parametersOf(parsed);
	return parsed.map(({ declarations, selectors, match }) => ({
		declarations,
		selectors,
		match: Object.fromEntries(
			Object.entries(match).map(([variant, text]) => [variant, parametersOf(text)])
		)
	}));
}

/** The messages of `catalog`, without its schema's address. */
function messagesOf(catalog: object): Map<string, unknown> {
	return new Map(Object.entries(catalog).filter(([key]) => key !== '$schema'));
}

const englishMessages = messagesOf(english);

describe.each([['fr', messagesOf(french)]])('the %s catalog', (_language, messages) => {
	it('has exactly the English messages', () => {
		expect([...messages.keys()].sort()).toEqual([...englishMessages.keys()].sort());
	});

	it.each([...englishMessages])('%s has the English parameters', (key, message) => {
		expect(shapeOf(messages.get(key))).toEqual(shapeOf(message));
	});
});
