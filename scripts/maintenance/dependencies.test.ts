/**
 * Tests of the dependency update's pure parts: which updates are breaking, widening exact
 * versions to caret ranges and pinning them back, and the list of changes.
 * @module
 */

import { describe, expect, it } from 'vitest';
import {
	dependencyChanges,
	isBreakingUpdate,
	isPinned,
	pinExact,
	widenToCaret
} from './dependencies.ts';

describe('isPinned', () => {
	it('pins horizon-design, its companion packages and the spatial navigation library', () => {
		expect(isPinned('horizon-design')).toBe(true);
		expect(isPinned('horizon-layout')).toBe(true);
		expect(isPinned('@bbc/tv-lrud-spatial')).toBe(true);
		expect(isPinned('vite')).toBe(false);
		expect(isPinned('@bbc/other')).toBe(false);
	});
});

describe('isBreakingUpdate', () => {
	it('lets minor and patch updates of a major version through', () => {
		expect(isBreakingUpdate('4.17.20', '4.18.1')).toBe(false);
		expect(isBreakingUpdate('6.0.3', '6.0.4')).toBe(false);
		expect(isBreakingUpdate('1.0.0-beta.1', '1.2.0')).toBe(false);
	});

	it('takes another major version for a breaking update', () => {
		expect(isBreakingUpdate('6.0.3', '7.0.2')).toBe(true);
		expect(isBreakingUpdate('1.19.0', '2.4.0')).toBe(true);
	});

	it('follows the caret rules of 0.y.z versions', () => {
		expect(isBreakingUpdate('0.8.1', '0.8.4')).toBe(false);
		expect(isBreakingUpdate('0.8.1', '0.9.0')).toBe(true);
		expect(isBreakingUpdate('0.0.3', '0.0.4')).toBe(true);
		expect(isBreakingUpdate('0.0.3', '0.0.3')).toBe(false);
	});

	it('takes anything but two exact versions for a breaking update', () => {
		expect(isBreakingUpdate('workspace:*', 'workspace:*')).toBe(true);
		expect(isBreakingUpdate('^1.0.0', '1.2.0')).toBe(true);
	});
});

describe('widenToCaret and pinExact', () => {
	const manifest = {
		name: 'example',
		private: true,
		dependencies: { telescope: 'workspace:*', valibot: '1.6.0', 'horizon-design': '3.0.1' },
		devDependencies: { typescript: '6.0.3', vite: '^8.0.0', canary: '2.0.0-rc.1' }
	};

	it('widens every exact version to a caret range, and leaves pinned packages and other specifiers', () => {
		expect(widenToCaret(manifest)).toStrictEqual({
			name: 'example',
			private: true,
			dependencies: { telescope: 'workspace:*', valibot: '^1.6.0', 'horizon-design': '3.0.1' },
			devDependencies: { typescript: '^6.0.3', vite: '^8.0.0', canary: '^2.0.0-rc.1' }
		});
	});

	it('pins caret ranges back to the version they start from', () => {
		const updated = {
			...widenToCaret(manifest),
			devDependencies: { typescript: '^6.0.4', vite: '^8.0.0', canary: '^2.0.0-rc.2' }
		};
		expect(pinExact(updated)).toStrictEqual({
			name: 'example',
			private: true,
			dependencies: { telescope: 'workspace:*', valibot: '1.6.0', 'horizon-design': '3.0.1' },
			devDependencies: { typescript: '6.0.4', vite: '8.0.0', canary: '2.0.0-rc.2' }
		});
	});

	it('keeps the order of the fields', () => {
		const widened = widenToCaret({ dependencies: {}, name: 'example', devDependencies: {} });
		expect(Object.keys(widened)).toStrictEqual(['dependencies', 'name', 'devDependencies']);
	});
});

describe('dependencyChanges', () => {
	it('lists the versions that moved, the package manager included, breaking ones marked', () => {
		const before = [
			{
				packageManager: 'pnpm@12.21.0',
				devDependencies: { typescript: '6.0.3', eslint: '10.16.0' }
			},
			{ dependencies: { valibot: '1.6.0' }, devDependencies: { vitest: '5.1.2' } }
		];
		const after = [
			{
				packageManager: 'pnpm@12.26.0',
				devDependencies: { typescript: '7.0.2', eslint: '10.16.0' }
			},
			{ dependencies: { valibot: '1.6.1' }, devDependencies: { vitest: '5.1.2' } }
		];
		expect(dependencyChanges(['package.json', 'app'], before, after)).toStrictEqual([
			{ project: 'package.json', name: 'typescript', from: '6.0.3', to: '7.0.2', breaking: true },
			{ project: 'package.json', name: 'pnpm', from: '12.21.0', to: '12.26.0', breaking: false },
			{ project: 'app', name: 'valibot', from: '1.6.0', to: '1.6.1', breaking: false }
		]);
	});

	it('leaves out added and removed dependencies', () => {
		const changes = dependencyChanges(
			['package.json'],
			[{ devDependencies: { removed: '1.0.0' } }],
			[{ devDependencies: { added: '1.0.0' } }]
		);
		expect(changes).toStrictEqual([]);
	});
});
