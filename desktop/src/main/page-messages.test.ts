/**
 * Tests of the check every IPC message's sender goes through.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isTrustedSender } from './page-messages.ts';

const ORIGIN = 'app://stargazing';
const TRUSTED = { contentsId: 1, isTopFrame: true, frameUrl: 'app://stargazing/title/movie/550' };

describe('isTrustedSender', () => {
	it("trusts our window's top frame showing our page", () => {
		expect(isTrustedSender(TRUSTED, 1, ORIGIN)).toBe(true);
	});

	it('refuses other web contents, frames inside the page, other origins and gone frames', () => {
		expect(isTrustedSender({ ...TRUSTED, contentsId: 2 }, 1, ORIGIN)).toBe(false);
		expect(isTrustedSender({ ...TRUSTED, isTopFrame: false }, 1, ORIGIN)).toBe(false);
		expect(
			isTrustedSender(
				{ ...TRUSTED, frameUrl: 'https://www.youtube-nocookie.com/embed/x' },
				1,
				ORIGIN
			)
		).toBe(false);
		expect(isTrustedSender({ ...TRUSTED, frameUrl: undefined }, 1, ORIGIN)).toBe(false);
	});
});
