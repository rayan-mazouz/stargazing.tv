/**
 * Component tests of the download page with a release: every build is offered, from the releases
 * repository, with its size; the builds of the visitor's platform come first (Linux, in the test
 * browser); and before the first release, the page says it is coming.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import * as v from 'valibot';
import { releasesRepositorySchema } from '#lib/configuration/website-configuration.ts';
import { parseReleaseManifest, type ReleaseManifest } from '#lib/releases/release-manifest.ts';
import releaseFixture from '../../../tests/fixtures/release.json';
import DownloadPage from './DownloadPage.svelte';

const RELEASES = 'https://github.com/rayan-mazouz/stargazing.tv-releases/releases/download/v1.4.0';

const repository = v.parse(releasesRepositorySchema, 'rayan-mazouz/stargazing.tv-releases');

function fixture(): ReleaseManifest {
	const result = parseReleaseManifest(releaseFixture);
	if (!result.ok) throw new Error(result.error);
	return result.value;
}

describe('DownloadPage', () => {
	it('offers every build of the release, from the releases repository', async () => {
		await render(DownloadPage, { repository, release: fixture() });
		await expect.element(page.getByText('Version 1.4.0')).toBeVisible();
		const windows = page.getByRole('region', { name: 'Windows' });
		await expect
			.element(windows.getByRole('link', { name: 'Installer, x64 and ARM64 181.2 MB' }))
			.toHaveAttribute('href', `${RELEASES}/stargazing-1.4.0-windows-setup.exe`);
		await expect
			.element(page.getByRole('region', { name: 'Android' }).getByRole('link', { name: /APK/ }))
			.toHaveAttribute('href', `${RELEASES}/stargazing-1.4.0.apk`);
		const allPlatforms = page.getByRole('region', { name: 'All platforms' });
		expect(allPlatforms.getByRole('link').elements()).toHaveLength(8);
	});

	it("suggests the visitor's platform first, its installer as the main action", async () => {
		await render(DownloadPage, { repository, release: fixture() });
		const suggested = page.getByRole('region', { name: 'For your device' });
		await expect.element(suggested.getByText('Linux')).toBeVisible();
		const links = suggested.getByRole('link');
		await expect.element(links.first()).toHaveAccessibleName('Debian and Ubuntu (.deb), x64 80 MB');
		await expect.element(links.first()).toHaveClass('bg-primary');
		expect(links.elements()).toHaveLength(2);
	});

	it('says the first release is coming before there is one', async () => {
		await render(DownloadPage, { repository, release: undefined });
		await expect.element(page.getByText('The first release is coming soon')).toBeVisible();
		expect(page.getByRole('link').elements()).toHaveLength(0);
	});
});
