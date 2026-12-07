/**
 * Tests of deep link parsing and of their delivery to the page.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { DeepLinkDelivery, deepLinkInArguments, parseDeepLink } from './deep-links.ts';

const LINK = { destination: 'together', code: '7KQ2M9XD' };

describe('parseDeepLink', () => {
	it.each([
		'stargazing://together/7KQ2-M9XD',
		'stargazing://together/7KQ2M9XD',
		'stargazing://together/7kq2-m9xd/'
	])('reads %s', (text) => {
		expect(parseDeepLink(text)).toEqual(LINK);
	});

	it.each([
		['https://stargazing.tv/together/7KQ2M9XD', 'another scheme'],
		['stargazing://title/7KQ2M9XD', 'another destination'],
		['stargazing://together/7KQ2M9XU', 'an invalid code'],
		['stargazing://together/', 'no code'],
		['stargazing://together/7KQ2M9XD/more', 'an extra segment'],
		['stargazing://together/7KQ2M9XD?x=1', 'a query'],
		['stargazing://together/7KQ2M9XD#x', 'a fragment'],
		['stargazing://user@together/7KQ2M9XD', 'a user'],
		['stargazing://together:80/7KQ2M9XD', 'a port'],
		['stargazing:together/7KQ2M9XD', 'no host'],
		[`stargazing://together/7KQ2M9XD${'/'.repeat(300)}`, 'an overlong link'],
		['--gpu-launcher=calc', 'a switch']
	])('refuses %s (%s)', (text) => {
		expect(parseDeepLink(text)).toBeUndefined();
	});
});

describe('deepLinkInArguments', () => {
	it('finds the link among the launch arguments', () => {
		const launch = [
			'/opt/stargazing/stargazing',
			'--no-sandbox',
			'--',
			'stargazing://together/7KQ2M9XD'
		];
		expect(deepLinkInArguments(launch)).toEqual(LINK);
	});

	it('takes the last valid link and ignores everything else', () => {
		const launch = [
			'app',
			'stargazing://together/AAAAAAAA',
			'stargazing://together/bad',
			'stargazing://together/7KQ2M9XD',
			'--flag'
		];
		expect(deepLinkInArguments(launch)).toEqual(LINK);
	});

	it('finds nothing in an ordinary launch', () => {
		expect(deepLinkInArguments(['app', '--flag', '.'])).toBeUndefined();
	});
});

describe('DeepLinkDelivery', () => {
	const first = { destination: 'together', code: 'AAAAAAAA' } as const;
	const second = { destination: 'together', code: 'BBBBBBBB' } as const;

	/** A delivery whose page records what it receives. */
	function delivery(): { links: unknown[]; delivery: DeepLinkDelivery } {
		const links: unknown[] = [];
		return { links, delivery: new DeepLinkDelivery((link) => links.push(link)) };
	}

	it('holds a link until the page is ready', () => {
		const { links, delivery: deliver } = delivery();
		const code = parseDeepLink('stargazing://together/AAAAAAAA');
		if (code === undefined) throw new Error('fixture');
		deliver.receive(code);
		expect(links).toEqual([]);
		deliver.pageReady();
		expect(links).toEqual([first]);
	});

	it('keeps only the newest link while the page is not ready', () => {
		const { links, delivery: deliver } = delivery();
		for (const text of ['stargazing://together/AAAAAAAA', 'stargazing://together/BBBBBBBB']) {
			const link = parseDeepLink(text);
			if (link !== undefined) deliver.receive(link);
		}
		deliver.pageReady();
		expect(links).toEqual([second]);
	});

	it('delivers at once while the page is ready, and holds again while it reloads', () => {
		const { links, delivery: deliver } = delivery();
		const [a, b] = ['stargazing://together/AAAAAAAA', 'stargazing://together/BBBBBBBB'].map(
			parseDeepLink
		);
		if (a === undefined || b === undefined) throw new Error('fixture');
		deliver.pageReady();
		deliver.receive(a);
		expect(links).toEqual([first]);
		deliver.pageGone();
		deliver.receive(b);
		expect(links).toEqual([first]);
		deliver.pageReady();
		expect(links).toEqual([first, second]);
		deliver.pageReady();
		expect(links).toEqual([first, second]);
	});
});
