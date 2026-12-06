/**
 * Component tests of the error page: the not-found text for a 404, the generic text otherwise,
 * and the way back home.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import ErrorPage from './ErrorPage.svelte';

describe('ErrorPage', () => {
	it('says the page was not found for a 404', async () => {
		await render(ErrorPage, { status: 404 });
		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Page not found');
		await expect
			.element(page.getByRole('link', { name: 'Go to the home page' }))
			.toHaveAttribute('href', '/');
	});

	it('says something went wrong for any other status', async () => {
		await render(ErrorPage, { status: 500 });
		await expect
			.element(page.getByRole('heading', { level: 1 }))
			.toHaveTextContent('Something went wrong');
	});
});
