/**
 * Unit tests of the Android app's navigation rules: Back, and invite links.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { backAction, inviteLinkCode } from './android-navigation.ts';

describe('backAction', () => {
	it('leaves the app from the home page', () => {
		expect(backAction({ atHome: true, canGoBack: true })).toBe('exit');
		expect(backAction({ atHome: true, canGoBack: false })).toBe('exit');
	});

	it('goes back in history elsewhere', () => {
		expect(backAction({ atHome: false, canGoBack: true })).toBe('historyBack');
	});

	it('goes home from a page opened with no history', () => {
		expect(backAction({ atHome: false, canGoBack: false })).toBe('goHome');
	});
});

describe('inviteLinkCode', () => {
	const website = 'https://stargazing.tv';

	it('opens the room of an invite link', () => {
		expect(inviteLinkCode('https://stargazing.tv/together/7KQ2-M9XD', website)).toBe('7KQ2M9XD');
		expect(inviteLinkCode('https://stargazing.tv/together/7kq2m9xd?ref=x#top', website)).toBe(
			'7KQ2M9XD'
		);
	});

	it('opens nothing for any other link', () => {
		const refused = [
			'',
			'not a url',
			'http://stargazing.tv/together/7KQ2M9XD',
			'https://evil.example/together/7KQ2M9XD',
			'https://stargazing.tv.evil.example/together/7KQ2M9XD',
			'https://user:secret@stargazing.tv/together/7KQ2M9XD',
			'https://stargazing.tv:8443/together/7KQ2M9XD',
			'https://stargazing.tv/',
			'https://stargazing.tv/together/',
			'https://stargazing.tv/together/7KQ2M9XD/extra',
			'https://stargazing.tv/together/%2F..%2Fsettings',
			'https://stargazing.tv/together/..',
			'https://stargazing.tv/fr/together/7KQ2M9XD',
			'https://stargazing.tv/settings',
			'https://stargazing.tv/together/7KQ2M9X',
			'https://stargazing.tv/together/7KQ2M9XDA',
			'https://stargazing.tv/together/7KQ2M9XU',
			'stargazing://together/7KQ2M9XD',
			'javascript:alert(1)'
		];
		for (const url of refused) expect(inviteLinkCode(url, website), url).toBeUndefined();
	});
});
