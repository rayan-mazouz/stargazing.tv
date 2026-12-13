// Captures the transition of pressing a movie card from a scrolled-down page: where does the
// scroll go?
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = '/tmp/opencode/frames-scroll';
mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:4187/';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

// Scroll down the home page to a card row.
await page.evaluate(() => {
	const cards = [...document.querySelectorAll('a[data-slot], a')];
	const row = document.querySelector('[data-slot="bottom-navigation"]')?.getBoundingClientRect().top;
	const card = [...document.querySelectorAll('a[href^="/movie/"], a[href^="/tv/"]')].find(
		(link) => link.getBoundingClientRect().top > 200 && link.getBoundingClientRect().bottom < row
	);
	if (card === undefined) throw new Error('no card found');
	card.scrollIntoView({ block: 'center' });
	card.dataset['probeCard'] = '1';
});
await page.waitForTimeout(600);
const cardBox = await page.evaluate(() => {
	const card = document.querySelector('[data-probe-card]');
	const rect = card.getBoundingClientRect();
	return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
});
console.log('card centre:', JSON.stringify(cardBox), 'scrollY:', await page.evaluate(() => Math.round(scrollY)));

const client = await context.newCDPSession(page);
const frames = [];
client.on('Page.screencastFrame', async (event) => {
	frames.push({ data: event.data });
	await client.send('Page.screencastFrameAck', { sessionId: event.sessionId });
});
await client.send('Page.startScreencast', { format: 'png', maxWidth: 390, maxHeight: 844, everyNthFrame: 1 });
await page.mouse.click(cardBox.x, cardBox.y);
await page.waitForTimeout(1500);
await client.send('Page.stopScreencast');
let index = 0;
for (const frame of frames) {
	writeFileSync(`${OUT}/f-${String(index).padStart(2, '0')}.png`, Buffer.from(frame.data, 'base64'));
	index += 1;
}
console.log(`wrote ${String(index)} frames; url now ${page.url()}`);
await browser.close();
