// Scrolls well down the home page, then taps a card in the viewport; captures the transition.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = '/tmp/opencode/frames-scroll2';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
await page.goto('http://localhost:4187/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.evaluate(() => scrollTo(0, 1800));
await page.waitForTimeout(800);
const cardBox = await page.evaluate(() => {
	const card = [...document.querySelectorAll('a[href^="/movie/"], a[href^="/tv/"]')].find(
		(link) => link.getBoundingClientRect().top > 150 && link.getBoundingClientRect().bottom < 700
	);
	const rect = card.getBoundingClientRect();
	card.dataset['probeCard'] = '1';
	return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
});
console.log('scrollY:', await page.evaluate(() => Math.round(scrollY)), 'card:', JSON.stringify(cardBox));

const client = await context.newCDPSession(page);
const frames = [];
client.on('Page.screencastFrame', async (event) => {
	frames.push({ data: event.data, timestamp: event.metadata.timestamp });
	await client.send('Page.screencastFrameAck', { sessionId: event.sessionId });
});
await client.send('Page.startScreencast', { format: 'png', maxWidth: 390, maxHeight: 844, everyNthFrame: 1 });
await page.mouse.click(cardBox.x, cardBox.y);
await page.waitForTimeout(1600);
await client.send('Page.stopScreencast');
let index = 0;
for (const frame of frames) {
	writeFileSync(`${OUT}/f-${String(index).padStart(2, '0')}.png`, Buffer.from(frame.data, 'base64'));
	index += 1;
}
console.log(`wrote ${String(index)} frames; url ${page.url()}; scrollY now ${await page.evaluate(() => Math.round(scrollY))}`);
await browser.close();
