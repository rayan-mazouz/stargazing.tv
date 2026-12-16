/**
 * Tests of the WordPiece tokenizer and BERT's normalization and word splitting, on a tiny
 * vocabulary written by hand: each expectation is worked out from Hugging Face's rules.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { WordPieceTokenizer } from './word-piece-tokenizer.ts';

const TOKENS = [
	'[UNK]',
	'hello',
	'world',
	',',
	'!',
	'+',
	'cafe',
	'naive',
	'un',
	'##fold',
	'##ing',
	'a',
	'##a',
	'##b',
	'abc',
	'日',
	'本',
	'σοφοσ'
];

const tokenizer = new WordPieceTokenizer(new Map(TOKENS.map((token, id) => [token, id])));

/** The tokens of `text`, as text for readable expectations. */
function tokens(text: string): (string | undefined)[] {
	return tokenizer.tokenIds(text).map((id) => TOKENS[id]);
}

describe('WordPieceTokenizer', () => {
	it('lowercases, strips accents, and splits off punctuation', () => {
		expect(tokens('Héllo, WORLD!')).toEqual(['hello', ',', 'world', '!']);
		expect(tokens('Café naïve')).toEqual(['cafe', 'naive']);
	});

	it('lowercases every capital sigma to σ, as Hugging Face does, even at the end of a word', () => {
		expect(tokens('ΣΟΦΟΣ')).toEqual(['σοφοσ']);
	});

	it('splits on ASCII punctuation that Unicode counts as a symbol', () => {
		expect(tokens('a+abc')).toEqual(['a', '+', 'abc']);
	});

	it('splits a word into the longest tokens from its start, continuing with ##', () => {
		expect(tokens('unfolding')).toEqual(['un', '##fold', '##ing']);
		expect(tokens('ab')).toEqual(['a', '##b']);
		expect(tokens('abc')).toEqual(['abc']);
	});

	it('drops a word it cannot split entirely, and only that word', () => {
		expect(tokens('hello abx world')).toEqual(['hello', 'world']);
		expect(tokens('unknown')).toEqual([]);
	});

	it('treats a word over 100 characters as unknown', () => {
		expect(tokens('a'.repeat(100))).toEqual(['a', ...Array<string>(99).fill('##a')]);
		expect(tokens('a'.repeat(101))).toEqual([]);
	});

	it('makes each CJK ideograph a word of its own', () => {
		expect(tokens('日本')).toEqual(['日', '本']);
		// Without the split, the unknown 語 would make the whole word unknown.
		expect(tokens('日本語')).toEqual(['日', '本']);
	});

	it('turns whitespace into separators and drops control and invisible characters', () => {
		expect(tokens('hello\tworld\n')).toEqual(['hello', 'world']);
		expect(tokens('hel​lo\u0000')).toEqual(['hello']);
		expect(tokens('hello world　!')).toEqual(['hello', 'world', '!']);
	});

	it('finds nothing in empty or blank text', () => {
		expect(tokens('')).toEqual([]);
		expect(tokens('  \n ')).toEqual([]);
	});
});
