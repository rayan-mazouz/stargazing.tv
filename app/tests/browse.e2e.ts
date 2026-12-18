/**
 * Browsing the catalog (AGENTS.md, What the interface shows), from TMDB's recorded fixtures: the
 * home page's featured title and rows, a card to its title page, a mouse's Back button closing a
 * card's preview before it goes back, the browse pages (All mixing
 * movies and series), the header's search field as the user types (a name, and a
 * description), a movie's page, a series with its seasons and episodes, and a person's page.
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

test('a finger held on a card opens its preview, and a tap elsewhere closes it as it lifts', async ({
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
	await page.locator('h1').dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7 });
	// The finger still down, the preview stays: it closes as the finger lifts.
	await expect(preview).toBeVisible();
	await page.locator('h1').dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 7 });
	await expect(preview).toBeHidden();
	await expect(page).toHaveURL('/');
	// Closing it puts the page back where the finger left it, not at its top.
	expect(await page.evaluate(() => scrollY)).toBe(scroll);
});

test("a finger held again on the open preview's card keeps it", async ({ page }) => {
	await page.clock.install();
	await page.goto('/');
	const card = page
		.getByRole('region', { name: 'Trending movies' })
		.getByRole('link')
		.filter({ hasText: 'The Man with the Bag' });
	await card.scrollIntoViewIfNeeded();
	const box = await card.boundingBox();
	if (box === null) throw new Error('the card has no box');
	const press = async (pointerId: number): Promise<void> => {
		await card.dispatchEvent('pointerdown', {
			pointerType: 'touch',
			pointerId,
			clientX: box.x + box.width / 2,
			clientY: box.y + box.height / 2
		});
		await page.clock.runFor(600);
		await card.dispatchEvent('pointerup', { pointerType: 'touch', pointerId });
	};
	await press(1);
	const preview = page.getByRole('dialog', { name: 'The Man with the Bag' });
	await expect(preview).toBeVisible();
	await press(2);
	await expect(preview).toBeVisible();
});

test('only the card a long press rests on shows its preview', async ({ page }) => {
	await page.goto('/');
	const first = page
		.getByRole('region', { name: 'Trending movies' })
		.locator('[data-title-card]')
		.first();
	await first.scrollIntoViewIfNeeded();
	const from = await first.boundingBox();
	if (from === null) throw new Error('the card has no box');
	// The card beside it in the same row: the finger slides straight to its centre and rests.
	const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
	const second = await page.evaluate(
		(origin) => {
			for (let x = origin.x + origin.width / 2 + 4; x < origin.x + origin.width * 2.5; x += 4) {
				const card = document.elementFromPoint(x, origin.y)?.closest('[data-title-card]');
				if (!(card instanceof HTMLElement)) continue;
				const box = card.getBoundingClientRect();
				return {
					href: card.getAttribute('href') ?? '',
					x: box.x + box.width / 2,
					y: box.y + box.height / 2
				};
			}
			throw new Error('no card beside the first');
		},
		{ x: from.x, y: start.y, width: from.width }
	);
	const end = { x: second.x, y: second.y };
	await first.dispatchEvent('pointerdown', {
		pointerType: 'touch',
		clientX: start.x,
		clientY: start.y
	});
	// The finger slides, slowly, onto the second card, and rests there: the press follows it.
	for (let step = 1; step <= 10; step += 1) {
		await first.dispatchEvent('pointermove', {
			pointerType: 'touch',
			clientX: start.x + ((end.x - start.x) * step) / 10,
			clientY: start.y + ((end.y - start.y) * step) / 10
		});
	}
	await page.waitForTimeout(1500);
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.getByRole('dialog').getByRole('link', { name: 'Details' }).click();
	await expect(page).toHaveURL(second.href);
});

test('watch later closes the preview', async ({ page }) => {
	await page.goto('/');
	const card = page
		.getByRole('region', { name: 'Trending movies' })
		.locator('[data-title-card]')
		.filter({ hasText: 'The Man with the Bag' });
	await card.scrollIntoViewIfNeeded();
	const box = await card.boundingBox();
	if (box === null) throw new Error('the card has no box');
	await card.dispatchEvent('pointerdown', {
		pointerType: 'touch',
		clientX: box.x + box.width / 2,
		clientY: box.y + box.height / 2
	});
	const preview = page.getByRole('dialog', { name: 'The Man with the Bag' });
	await expect(preview).toBeVisible();
	await preview.getByRole('button', { name: 'Add to watch later' }).click();
	await expect(preview).toBeHidden();
	await expect(page).toHaveURL('/');
});

test("a mouse's Back button closes the preview the pointer opened, then goes back", async ({
	page
}) => {
	await page.goto('/movies');
	await page.goto('/');
	const card = page
		.getByRole('region', { name: 'Trending movies' })
		.locator('[data-title-card]')
		.filter({ hasText: 'The Man with the Bag' });
	await card.scrollIntoViewIfNeeded();
	const box = await card.boundingBox();
	if (box === null) throw new Error('the card has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
	// The pointer's preview is no dialog: it is hidden from assistive technology, like a tooltip.
	const preview = page.locator('[data-title-preview]');
	await expect(preview).toBeVisible();
	// Playwright's mouse has no Back button: the browser's own input sends one, as a real mouse's.
	const session = await page.context().newCDPSession(page);
	const pressBack = async (): Promise<void> => {
		const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'back' as const };
		await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', clickCount: 1, ...at });
		await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', clickCount: 1, ...at });
	};
	await pressBack();
	await expect(preview).toBeHidden();
	await expect(page).toHaveURL('/');
	await page.mouse.move(0, 0);
	await pressBack();
	await expect(page).toHaveURL('/movies');
});

test('Escape closes the preview the pointer opened, then goes back', async ({ page }) => {
	await page.goto('/movies');
	await page.goto('/');
	const card = page
		.getByRole('region', { name: 'Trending movies' })
		.locator('[data-title-card]')
		.filter({ hasText: 'The Man with the Bag' });
	await card.scrollIntoViewIfNeeded();
	const box = await card.boundingBox();
	if (box === null) throw new Error('the card has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
	const preview = page.locator('[data-title-preview]');
	await expect(preview).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(preview).toBeHidden();
	await expect(page).toHaveURL('/');
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/movies');
});

test('a press anywhere cancels a hover the pointer has started', async ({ page }) => {
	await page.goto('/');
	const card = page
		.getByRole('region', { name: 'Trending movies' })
		.getByRole('link')
		.filter({ hasText: 'The Man with the Bag' });
	await card.scrollIntoViewIfNeeded();
	const box = await card.boundingBox();
	if (box === null) throw new Error('the card has no box');
	await card.dispatchEvent('pointerenter', {
		pointerType: 'mouse',
		clientX: box.x + box.width / 2,
		clientY: box.y + box.height / 2
	});
	await page.locator('h1').dispatchEvent('pointerdown', { pointerType: 'mouse' });
	// Past the hover's delay: the press cancelled it, so nothing opens.
	await page.waitForTimeout(1000);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/');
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
	const field = page.getByRole('searchbox', { name: 'Search movies, series, anime and people' });
	await field.fill('dune');
	await expect(page).toHaveURL('/search?query=dune');
	await expect(page.getByRole('link', { name: /^Dune: Part Two/ }).first()).toBeVisible();
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('dune');
	await page.goBack();
	await expect(page).toHaveURL('/movies');
	await expect(field).toHaveValue('');
});

test('the arrows reach the clear button, which empties the field', async ({ page }) => {
	await page.goto('/movies');
	const field = page.getByRole('searchbox', { name: 'Search movies, series, anime and people' });
	const clear = page.getByRole('button', { name: 'Clear search' });
	await expect(clear).toHaveCount(0);
	await field.fill('dune');
	await expect(page).toHaveURL('/search?query=dune');
	// Right past the caret's end leaves the field for the clear button, then the search button.
	await page.keyboard.press('ArrowRight');
	await expect(clear).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await page.keyboard.press('Enter');
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	await expect(clear).toHaveCount(0);
});

test('a search describing titles lists the titles about it', async ({ page }) => {
	await page.goto('/series');
	await page
		.getByRole('searchbox', { name: 'Search movies, series, anime and people' })
		.fill('k drama');
	await expect(page).toHaveURL('/search?query=k+drama');
	// "k drama" reads as Korean drama series: the fake TMDB answers that discover with its series.
	await expect(page.getByRole('link', { name: /^Dexter: Resurrection 2025/ })).toBeVisible();
});

test("a title's Back button returns to the browse page as it was left", async ({ page }) => {
	await page.goto('/movies');
	await page.getByRole('link', { name: /^Clayface 2026/ }).click();
	await expect(page).toHaveURL(/\/movie\/\d+$/);
	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page).toHaveURL('/movies');
	await expect(page.getByRole('link', { name: /^Clayface 2026/ })).toBeVisible();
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
