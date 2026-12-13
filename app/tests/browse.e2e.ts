/**
 * Browsing the catalog (AGENTS.md, What the interface shows), from TMDB's recorded fixtures: the
 * home page's featured title and rows, a card to its title page, the browse pages (All mixing
 * movies and series), the search field of the browse pages as the user types, a movie's page, a series with its seasons and episodes, and a person's page.
 * @module
 */

import { expect, test } from './app-test.ts';

test('the home page features a title and lists the trending ones, each leading to its page', async ({
	page
}) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
	await expect(page.getByRole('link', { name: 'Details' })).toBeVisible();
	const movies = page.getByRole('region', { name: 'Trending movies' });
	await expect(movies.getByRole('listitem').first()).toBeVisible();
	await expect(page.getByRole('region', { name: 'Trending series' })).toBeVisible();

	const card = movies.getByRole('link').filter({ hasText: 'The Man with the Bag' });
	await card.click();
	await expect(page).toHaveURL('/movie/1137888');
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Play', exact: true })).toBeVisible();
});

test('a finger held on a card opens its preview, and a tap elsewhere closes it', async ({
	page
}) => {
	await page.goto('/');
	const card = page
		.getByRole('region', { name: 'Trending movies' })
		.getByRole('link')
		.filter({ hasText: 'The Man with the Bag' });
	await card.scrollIntoViewIfNeeded();
	const scroll = await page.evaluate(() => scrollY);
	// The page is down the list, where a jump to its top would show.
	expect(scroll).toBeGreaterThan(0);
	const box = await card.boundingBox();
	if (box === null) throw new Error('the card has no box');
	await card.dispatchEvent('pointerdown', {
		pointerType: 'touch',
		clientX: box.x + box.width / 2,
		clientY: box.y + box.height / 2
	});

	const preview = page.getByRole('dialog', { name: 'The Man with the Bag' });
	await expect(preview).toBeVisible();
	// A long touch's dialog takes the focus itself: none of its actions shows as chosen.
	await expect(preview).toBeFocused();
	await expect(preview.getByRole('link', { name: 'Play' })).not.toBeFocused();
	await page.locator('h1').dispatchEvent('pointerdown', { pointerType: 'touch' });
	await expect(preview).toBeHidden();
	await expect(page).toHaveURL('/');
	// Closing it puts the page back where the finger left it, not at its top.
	expect(await page.evaluate(() => scrollY)).toBe(scroll);
});

test('the movies page lists movies', async ({ page }) => {
	await page.goto('/movies');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Movies');
	await expect(page.getByRole('link', { name: /^Clayface 2026/ })).toBeVisible();
});

test('the All page lists movies and series together', async ({ page }) => {
	await page.goto('/all');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('All');
	await expect(page.getByRole('link', { name: /^Clayface 2026/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Dexter: Resurrection 2025/ })).toBeVisible();
});

test('the search field shows results as the user types, and Back returns', async ({ page }) => {
	await page.goto('/movies');
	const field = page.getByRole('searchbox', { name: 'Search movies, series and people' });
	await field.fill('dune');
	await expect(page).toHaveURL('/search?query=dune');
	await expect(page.getByRole('link', { name: /^Dune: Part Two/ }).first()).toBeVisible();
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('dune');
	await page.goBack();
	await expect(page).toHaveURL('/movies');
	await expect(field).toHaveValue('');
});

test("a movie's page shows what a viewer wants to know", async ({ page }) => {
	await page.goto('/movie/129');
	const title = page.getByRole('article');
	// The title is its logo, named by its alt text.
	await expect(title.getByRole('heading', { level: 1 })).toHaveAccessibleName('Spirited Away');
	await expect(title.getByText('Prepare to be spirited away.')).toBeVisible();
	await expect(title.getByRole('link', { name: 'Hayao Miyazaki', exact: true })).toBeVisible();
	await expect(
		page.getByRole('region', { name: 'Cast' }).getByRole('link', { name: /^Rumi Hiiragi/ })
	).toBeVisible();
	await expect(title.getByRole('link', { name: 'Play', exact: true })).toHaveAttribute(
		'href',
		'/watch/movie/129'
	);
});

test("a series' page lists its aired episodes, each to play", async ({ page }) => {
	await page.goto('/series/105248');
	await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(
		'Cyberpunk: Edgerunners'
	);
	const seasons = page.getByRole('region', { name: 'Seasons' });
	await expect(seasons.getByRole('heading', { level: 3 })).toHaveCount(10);
	await expect(seasons.getByRole('link', { name: 'Play episode 1: Let You Down' })).toHaveAttribute(
		'href',
		'/watch/series/105248/1/1'
	);
});

test("a person's page lists their titles", async ({ page }) => {
	await page.goto('/person/137427');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Denis Villeneuve');
	await expect(page.getByRole('heading', { name: 'Titles' })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Dune: Part Two/ }).first()).toBeVisible();
});

test("a title TMDB doesn't have shows the not-found page", async ({ page }) => {
	await page.goto('/movie/999999999');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});
