/**
 * Watch together end to end (AGENTS.md, Watch together): two and three participants, each its own
 * app, in rooms of the local backend. A room started from a title, joined with its code and with
 * its invite link's page; every kind of change (play, pause, seek, speed, provider, episode,
 * title) made by each participant reaching the others, with the notice saying who; a dropped
 * connection coming back into the room as the same participant, with what changed meanwhile;
 * leaving, by Back (which asks first) and from the room's panel, the others told and the one who
 * left playing on alone; and a pause the player didn't command, out of sync with the room until
 * Catch up or Play.
 * @module
 */

import type { Locator, Page, WebSocketRoute } from '@playwright/test';
import { expectNoAxeViolations } from './axe.ts';
import {
	openSettings,
	playerPaused,
	playerPosition,
	playerRate,
	waitForPlayback,
	waitUntilPlaying
} from './player.ts';
import { expect, test } from './room-participants.ts';

/** The series rooms start on, and its title. */
const SERIES = { id: 105248, name: 'Cyberpunk: Edgerunners' } as const;

/**
 * How far apart two participants' positions may be read while in sync: under the drift's seek
 * threshold (2 s), with room for reading the players one after the other.
 */
const SYNC_TOLERANCE = 1.5;

/** How long a room's change may take to reach every participant, a new stream to load included. */
const CHANGE_TIMEOUT_MS = 20_000;

/** A participant: its display name and its app. */
interface Participant {
	readonly name: string;
	readonly page: Page;
}

/** Moves the pointer over the picture, which shows the controls. */
async function showControls(page: Page): Promise<void> {
	await page.locator('[data-player-surface]').hover();
}

/**
 * Presses one of the player's controls, by its name; Play and Pause are the control bar's (not
 * the large Play over a paused picture).
 */
async function pressControl(page: Page, name: string): Promise<void> {
	await showControls(page);
	if (name === 'Play' || name === 'Pause') {
		const control = page.locator('[data-player-play]');
		await expect(control).toHaveAccessibleName(name);
		await control.click();
		return;
	}
	await page.getByRole('button', { name, exact: true }).click();
}

/** Opens the room's panel in the player and returns it. */
async function openRoomPanel(page: Page): Promise<Locator> {
	await pressControl(page, 'Your room');
	const panel = page.getByRole('dialog', { name: 'Watch together' });
	await expect(panel).toBeVisible();
	return panel;
}

/** Closes the panel open in the player. */
async function closePanel(page: Page, panel: Locator): Promise<void> {
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
}

/**
 * Starts a room as `name` from the series' page, which opens its first episode, playing: the
 * room's code, as the room's panel shows it.
 */
async function startRoom(page: Page, name: string): Promise<string> {
	await page.goto(`/series/${String(SERIES.id)}`);
	await page.getByRole('button', { name: 'Watch together' }).click();
	const dialog = page.getByRole('dialog', { name: 'Watch together' });
	await expect(dialog).toBeVisible();
	await expectNoAxeViolations(page);
	await dialog.getByRole('textbox', { name: 'Your name in rooms' }).fill(name);
	await dialog.getByRole('button', { name: 'Start the room' }).click();
	await expect(page).toHaveURL(`/watch/series/${String(SERIES.id)}/1/1`, {
		timeout: CHANGE_TIMEOUT_MS
	});
	await waitUntilPlaying(page);
	const panel = await openRoomPanel(page);
	const code = await panel.getByText(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/).textContent();
	await closePanel(page, panel);
	if (code === null) throw new Error('the room panel shows no code');
	return code;
}

/** Joins the room `code` as `name` with the code typed, lowercase and without its dash. */
async function joinWithCode(page: Page, name: string, code: string): Promise<void> {
	await page.goto('/together');
	await page.getByRole('textbox', { name: 'Room code' }).fill(code.replace('-', '').toLowerCase());
	await page.getByRole('textbox', { name: 'Your name in rooms' }).fill(name);
	await page.getByRole('button', { name: 'Join' }).click();
}

/** Joins the room `code` as `name` from its invite link's page. */
async function joinFromInvite(page: Page, name: string, code: string): Promise<void> {
	await page.goto(`/together/${code.replace('-', '')}`);
	await expect(page.getByText(code, { exact: true })).toBeVisible();
	await page.getByRole('textbox', { name: 'Your name in rooms' }).fill(name);
	await page.getByRole('button', { name: 'Join' }).click();
}

/** Waits until every participant plays the room's movie or episode at `path`. */
async function expectAllAt(participants: readonly Participant[], path: string): Promise<void> {
	for (const { page } of participants) {
		await expect(page).toHaveURL(path, { timeout: CHANGE_TIMEOUT_MS });
	}
}

/** Waits until every participant is paused, or every one plays. */
async function expectAllPaused(
	participants: readonly Participant[],
	paused: boolean
): Promise<void> {
	for (const { page } of participants) {
		await expect.poll(() => playerPaused(page), { timeout: CHANGE_TIMEOUT_MS }).toBe(paused);
	}
}

/** The spread of the participants' positions, in seconds. */
async function positionSpread(participants: readonly Participant[]): Promise<number> {
	const positions = await Promise.all(participants.map(({ page }) => playerPosition(page)));
	return Math.max(...positions) - Math.min(...positions);
}

/** Waits until the participants' positions are together. */
async function expectInSync(participants: readonly Participant[]): Promise<void> {
	await expect
		.poll(() => positionSpread(participants), { timeout: CHANGE_TIMEOUT_MS })
		.toBeLessThan(SYNC_TOLERANCE);
}

/** Waits until `page` shows the room's notice `text` (the latest of those that say it). */
async function expectNotice(page: Page, text: string): Promise<void> {
	await expect(page.getByRole('status').getByText(text, { exact: true }).last()).toBeVisible({
		timeout: CHANGE_TIMEOUT_MS
	});
}

/** The participants other than `participant`. */
function othersThan(
	participants: readonly Participant[],
	participant: Participant
): readonly Participant[] {
	return participants.filter((each) => each !== participant);
}

/** Picks `option` in the radio group `group` of the player's settings, then closes them. */
async function pickSetting(page: Page, group: string, option: string): Promise<void> {
	const settings = await openSettings(page);
	await settings
		.getByRole('radiogroup', { name: group })
		.getByText(option, { exact: true })
		.click();
	await closePanel(page, settings);
}

/** Checks the player's settings show `option` checked in the radio group `group`. */
async function expectSetting(page: Page, group: string, option: string): Promise<void> {
	const settings = await openSettings(page);
	await expect(
		settings.getByRole('radiogroup', { name: group }).getByRole('radio', { name: option })
	).toBeChecked({ timeout: CHANGE_TIMEOUT_MS });
	await closePanel(page, settings);
}

/** Plays episode `episode` of the season playing, from the player's episode list. */
async function chooseEpisode(page: Page, episode: number): Promise<void> {
	await pressControl(page, 'Episodes');
	const episodes = page.getByRole('dialog', { name: 'Episodes' });
	await episodes.getByRole('button', { name: new RegExp(`^${String(episode)}\\. `) }).click();
}

/** Goes back from the player to the title playing, with the control bar's link. */
async function backToTitle(page: Page): Promise<void> {
	await showControls(page);
	// The control bar's, above the one below the player.
	await page
		.getByRole('link', { name: /^Back to / })
		.first()
		.click();
}

/**
 * Plays another title from the player, as a user does: back to the title playing, then the first
 * title of the header's `section` (Movies or Series), and its Play. Returns the path of the
 * player's page it opens.
 */
async function playFromBrowse(page: Page, section: 'Movies' | 'Series'): Promise<string> {
	await backToTitle(page);
	await page.getByRole('link', { name: section, exact: true }).click();
	const kind = section === 'Movies' ? 'movie' : 'series';
	await page.getByRole('main').locator(`a[href^="/${kind}/"]`).first().click();
	await page.getByRole('link', { name: 'Play', exact: true }).click();
	await expect(page).toHaveURL(
		section === 'Movies' ? /\/watch\/movie\/\d+$/ : /\/watch\/series\/\d+\/1\/1$/
	);
	return new URL(page.url()).pathname;
}

/**
 * Starts a room as Ana and has the others join it: Ben with the code, Cleo (when three) from the
 * invite link's page. Each lands on the room's episode, playing it in sync.
 */
async function openRoom(
	page: Page,
	participant: () => Promise<Page>,
	count: 2 | 3
): Promise<readonly Participant[]> {
	const ana = { name: 'Ana', page };
	const code = await startRoom(page, ana.name);
	const ben = { name: 'Ben', page: await participant() };
	await joinWithCode(ben.page, ben.name, code);
	const participants = [ana, ben];
	if (count === 3) {
		const cleo = { name: 'Cleo', page: await participant() };
		await joinFromInvite(cleo.page, cleo.name, code);
		participants.push(cleo);
	}
	await expectAllAt(participants, `/watch/series/${String(SERIES.id)}/1/1`);
	for (const { page: each } of participants) await waitUntilPlaying(each);
	await expectInSync(participants);
	return participants;
}

test.describe.configure({ timeout: 180_000 });

test('three people start and join a room, and play, pause, seek, speed and provider changes from each reach the others', async ({
	page,
	participant
}) => {
	const participants = await openRoom(page, participant, 3);
	const [ana] = participants;
	if (ana === undefined) throw new Error('no participant');

	const panel = await openRoomPanel(ana.page);
	await expect(panel.getByRole('heading', { name: 'In the room (3)' })).toBeVisible();
	for (const { name } of participants) {
		await expect(panel.getByRole('listitem').filter({ hasText: name })).toBeVisible();
	}
	await expect(panel.getByRole('listitem').filter({ hasText: 'Ana' })).toContainText('You');
	await expectNoAxeViolations(ana.page);
	await closePanel(ana.page, panel);

	const speeds = ['1.5×', '0.75×', 'Normal'] as const;
	const rates = [1.5, 0.75, 1] as const;
	const providers = ['Nebula', 'Polaris', 'Light'] as const;
	for (const [index, actor] of participants.entries()) {
		const others = othersThan(participants, actor);

		await pressControl(actor.page, 'Pause');
		await expectAllPaused(participants, true);
		await expectNotice(others[0]?.page ?? actor.page, `${actor.name} paused`);
		await expectInSync(participants);

		await pressControl(actor.page, 'Play');
		await expectAllPaused(participants, false);
		await expectNotice(others[1]?.page ?? actor.page, `${actor.name} played`);

		const before = await playerPosition(actor.page);
		for (let press = 0; press < 3; press++) await pressControl(actor.page, 'Forward 10 seconds');
		for (const { page: other } of others) {
			await expect
				.poll(() => playerPosition(other), { timeout: CHANGE_TIMEOUT_MS })
				.toBeGreaterThan(before + 25);
		}
		await expectInSync(participants);

		const speed = speeds[index] ?? 'Normal';
		const rate = rates[index] ?? 1;
		await pickSetting(actor.page, 'Speed', speed);
		for (const { page: other } of others) {
			// The drift correction may nudge the rate by 5 % either way.
			await expect
				.poll(async () => Math.abs((await playerRate(other)) / rate - 1), {
					timeout: CHANGE_TIMEOUT_MS
				})
				.toBeLessThanOrEqual(0.05 + 1e-9);
		}
		await expectNotice(
			others[0]?.page ?? actor.page,
			speed === 'Normal'
				? `${actor.name} set the speed back to normal`
				: `${actor.name} set the speed to ${speed}`
		);

		const provider = providers[index] ?? 'Light';
		await pickSetting(actor.page, 'Provider', provider);
		await expectNotice(others[1]?.page ?? actor.page, `${actor.name} switched to ${provider}`);
		for (const { page: other } of others) await expectSetting(other, 'Provider', provider);
		await expectInSync(participants);
	}
});

test('changes of episode and of title from each participant reach the other', async ({
	page,
	participant
}) => {
	const participants = await openRoom(page, participant, 2);
	const [ana, ben] = participants;
	if (ana === undefined || ben === undefined) throw new Error('no participant');

	await chooseEpisode(ana.page, 2);
	await expectAllAt(participants, `/watch/series/${String(SERIES.id)}/1/2`);
	await expectNotice(ben.page, 'Ana changed the episode');
	await waitUntilPlaying(ben.page);

	await chooseEpisode(ben.page, 3);
	await expectAllAt(participants, `/watch/series/${String(SERIES.id)}/1/3`);
	await expectNotice(ana.page, 'Ben changed the episode');

	const movie = await playFromBrowse(ben.page, 'Movies');
	await expectAllAt(participants, movie);
	await expectNotice(ana.page, 'Ben changed the title');
	await waitUntilPlaying(ana.page);
	await expectInSync(participants);

	const series = await playFromBrowse(ana.page, 'Series');
	await expectAllAt(participants, series);
	await expectNotice(ben.page, 'Ana changed the title');
	await waitUntilPlaying(ben.page);
	await expectInSync(participants);
});

test('a dropped connection comes back into the room with what changed meanwhile', async ({
	page,
	participant
}) => {
	const benPage = await participant();
	// Ben's room socket goes through the test, which can drop it and refuse new ones.
	let online = true;
	let socket: { readonly page: WebSocketRoute; readonly server: WebSocketRoute } | undefined;
	await benPage.routeWebSocket(/\/v0\/rooms\/[0-9A-Z]+\/socket$/u, (route) => {
		if (!online) {
			void route.close({ code: 1001 });
			return;
		}
		socket = { page: route, server: route.connectToServer() };
	});

	const ana = { name: 'Ana', page };
	const code = await startRoom(page, ana.name);
	const ben = { name: 'Ben', page: benPage };
	await joinWithCode(benPage, ben.name, code);
	await expectAllAt([ana, ben], `/watch/series/${String(SERIES.id)}/1/1`);
	await waitUntilPlaying(benPage);
	await expectInSync([ana, ben]);

	online = false;
	await socket?.server.close();
	await socket?.page.close({ code: 1001 });
	await expectNotice(benPage, 'Connection to the room lost. Reconnecting…');
	await expectNotice(page, 'Ben left');

	await pressControl(page, 'Pause');
	await expect.poll(() => playerPaused(page)).toBe(true);
	// Ben's player plays on alone meanwhile.
	expect(await playerPaused(benPage)).toBe(false);

	online = true;
	await expectNotice(benPage, 'Back in the room');
	await expectNotice(page, 'Ben joined');
	await expect.poll(() => playerPaused(benPage), { timeout: CHANGE_TIMEOUT_MS }).toBe(true);
	await expectInSync([ana, ben]);
	const panel = await openRoomPanel(page);
	await expect(panel.getByRole('heading', { name: 'In the room (2)' })).toBeVisible();
	await closePanel(page, panel);

	await pressControl(benPage, 'Play');
	await expectAllPaused([ana, ben], false);
	await expectNotice(page, 'Ben played');
});

test('Back asks before leaving; a participant who leaves plays on alone, and the others are told', async ({
	page,
	participant
}) => {
	const participants = await openRoom(page, participant, 3);
	const [ana, ben, cleo] = participants;
	if (ana === undefined || ben === undefined || cleo === undefined) {
		throw new Error('no participant');
	}
	const episode = `/watch/series/${String(SERIES.id)}/1/1`;

	// Back from the player's page asks first: Stay keeps Ben in the room, on the player.
	await ben.page.keyboard.press('Escape');
	const leaving = ben.page.getByRole('alertdialog', { name: 'Leave the room?' });
	await expect(leaving).toBeVisible();
	await expectNoAxeViolations(ben.page);
	await leaving.getByRole('button', { name: 'Stay' }).click();
	await expect(leaving).toBeHidden();
	await expect(ben.page).toHaveURL(episode);
	// Confirmed, it leaves the room and goes back, to the page Ben joined from.
	await ben.page.keyboard.press('Escape');
	await leaving.getByRole('button', { name: 'Leave the room' }).click();
	await expect(ben.page).toHaveURL('/together');
	await expectNotice(ana.page, 'Ben left');
	await expectNotice(cleo.page, 'Ben left');

	const panel = await openRoomPanel(cleo.page);
	await panel.getByRole('button', { name: 'Leave the room' }).click();
	await expect(panel).toBeHidden();
	await expectNotice(ana.page, 'Cleo left');
	await showControls(cleo.page);
	await expect(cleo.page.getByRole('button', { name: 'Watch together' })).toBeVisible();

	await pressControl(ana.page, 'Pause');
	await expect.poll(() => playerPaused(ana.page)).toBe(true);
	await waitForPlayback(cleo.page, (await playerPosition(cleo.page)) + 1);
	expect(await playerPaused(cleo.page)).toBe(false);
});

test("a pause the player didn't command leaves the participant out of sync until Catch up or Play", async ({
	page,
	participant
}) => {
	const participants = await openRoom(page, participant, 2);
	const [ana, ben] = participants;
	if (ana === undefined || ben === undefined) throw new Error('no participant');
	const outOfSync = ben.page.getByText("You're paused. The room plays on.", { exact: true });
	const catchUp = ben.page.getByRole('button', { name: 'Catch up' });

	// The system pausing the video, as Android does when another app takes the audio focus.
	const pauseFromOutside = (): Promise<void> =>
		ben.page.locator('video').evaluate((video: HTMLVideoElement) => {
			video.pause();
		});

	await pauseFromOutside();
	await expect(outOfSync).toBeVisible();
	await expectNoAxeViolations(ben.page);
	// The room plays on: Ana neither pauses nor is told anything.
	const stopped = await playerPosition(ben.page);
	await waitForPlayback(ana.page, stopped + 2);
	expect(await playerPaused(ana.page)).toBe(false);

	// A seek in the room meanwhile doesn't resume Ben.
	for (let press = 0; press < 3; press++) await pressControl(ana.page, 'Forward 10 seconds');
	await expect.poll(() => playerPosition(ana.page)).toBeGreaterThan(stopped + 25);
	expect(await playerPaused(ben.page)).toBe(true);
	await expect(outOfSync).toBeVisible();

	await catchUp.click();
	await expect(outOfSync).toBeHidden();
	await expectAllPaused(participants, false);
	await expectInSync(participants);

	// Paused out of sync again, then the room pauses: Ben's Play applies the room's state first,
	// then asks the room to play, since the room is paused.
	await pauseFromOutside();
	await expect(outOfSync).toBeVisible();
	await pressControl(ana.page, 'Pause');
	await expect.poll(() => playerPaused(ana.page)).toBe(true);
	// Once the room's pause reached Ben, who stays paused out of sync meanwhile.
	await expectNotice(ben.page, 'Ana paused');
	await expect(outOfSync).toBeVisible();
	await pressControl(ben.page, 'Play');
	await expect(outOfSync).toBeHidden();
	await expectAllPaused(participants, false);
	await expectNotice(ana.page, 'Ben played');
	await expectInSync(participants);
});
