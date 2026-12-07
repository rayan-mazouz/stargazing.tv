/**
 * Tests of the invite page's language: the preferred locale among the browser's languages, and
 * when an invite link moves to its French address.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { localizedInvitePath, preferredLocale } from './preferred-locale.ts';

const invite = new URL('https://stargazing.tv/together/7KQ2M9XD');

describe('preferredLocale', () => {
	it.each([
		[['fr'], 'fr'],
		[['fr-CA', 'en'], 'fr'],
		[['de-DE', 'FR-be', 'en'], 'fr'],
		[['en-GB', 'fr'], 'en'],
		[['de', 'es'], undefined],
		[[], undefined]
	] as const)('reads %j as %s', (languages, expected) => {
		expect(preferredLocale(languages)).toBe(expected);
	});
});

describe('localizedInvitePath', () => {
	it('moves an invite opened from elsewhere to French when French comes first', () => {
		expect(localizedInvitePath(invite, '', ['fr-FR', 'en'])).toBe('/fr/together/7KQ2M9XD');
		expect(localizedInvitePath(invite, 'https://chat.example/', ['fr'])).toBe(
			'/fr/together/7KQ2M9XD'
		);
	});

	it('keeps the invite in English for a visitor who prefers English or no known language', () => {
		expect(localizedInvitePath(invite, '', ['en-US', 'fr'])).toBeUndefined();
		expect(localizedInvitePath(invite, '', ['de'])).toBeUndefined();
	});

	it('keeps the language a visitor picked on the website', () => {
		expect(
			localizedInvitePath(invite, 'https://stargazing.tv/fr/together/7KQ2M9XD', ['fr'])
		).toBeUndefined();
	});

	it('leaves every other page alone', () => {
		for (const path of ['/', '/download', '/fr/together/7KQ2M9XD', '/together/a/b']) {
			expect(
				localizedInvitePath(new URL(path, 'https://stargazing.tv'), '', ['fr'])
			).toBeUndefined();
		}
	});
});
