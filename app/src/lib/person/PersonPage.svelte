<!--
@component
A person's page (AGENTS.md, What the interface shows): their photo, name, what they are known
for, birth and death, their links elsewhere, their biography, and their aired titles, newest
first, a screenful at a time. Entering the titles' section with the arrows focuses the title last
focused there (see `spatial-navigation`).
-->
<script lang="ts">
	import { Button, buttonVariants } from 'horizon-design';
	import ExternalIcon from '~icons/mingcute/external-link-line';
	import UserIcon from '~icons/mingcute/user-3-line';
	import { today } from '#lib/catalog/calendar-date.ts';
	import type { ExternalSite } from '#lib/catalog/external-links.ts';
	import type { PersonDetails } from '#lib/catalog/person.ts';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { systemClock } from '#lib/clock.ts';
	import { formatDate, yearsBetween } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import TitleCard from '#lib/title/TitleCard.svelte';

	let { person }: { person: PersonDetails } = $props();

	const creditsId = $props.id();

	/** How many titles show at first, and how many more each press of "Show more" adds. */
	const CREDITS_STEP = 30;

	const SITE_NAMES: Readonly<Record<ExternalSite, () => string>> = {
		instagram: m.site_instagram,
		x: m.site_x,
		facebook: m.site_facebook,
		tiktok: m.site_tiktok
	};

	const SIZES =
		'(min-width: 96rem) 12rem, (min-width: 64rem) 11rem, (min-width: 40rem) 10rem, 45vw';

	let shownCredits = $state(CREDITS_STEP);
	let biographyOpen = $state(false);
	/** Whether the closed biography is cut short, so "Read more" has something to show. */
	let biographyCut = $state(false);

	/**
	 * Watches whether the biography overflows its six closed lines. Any change that could change
	 * the answer (the width, another person's text) resizes the paragraph; while it is open, the
	 * last answer stays.
	 */
	function measureBiography(element: HTMLElement): () => void {
		const observer = new ResizeObserver(() => {
			if (!biographyOpen) biographyCut = element.scrollHeight > element.clientHeight;
		});
		observer.observe(element);
		return () => {
			observer.disconnect();
		};
	}

	const credits = $derived(person.credits.slice(0, shownCredits));
	const age = $derived(
		person.birthday === undefined
			? undefined
			: yearsBetween(
					person.birthday,
					person.deathday ?? today(systemClock, Intl.DateTimeFormat().resolvedOptions().timeZone)
				)
	);
</script>

<svelte:head>
	<title>{m.page_title({ page: person.name })}</title>
</svelte:head>

<article class="flex flex-col gap-10 px-4 py-8 sm:px-8">
	<div class="flex flex-col gap-6 sm:flex-row sm:items-start">
		<div
			class="relative aspect-2/3 w-40 shrink-0 overflow-hidden rounded-xl bg-surface ring-1 ring-border sm:w-56"
		>
			<TmdbImage
				path={person.profilePath}
				kind="profile"
				alt=""
				sizes="(min-width: 40rem) 14rem, 10rem"
				loading="eager"
				class="size-full object-cover"
			/>
			{#if person.profilePath === undefined}
				<span class="absolute inset-0 grid place-items-center text-faint">
					<UserIcon class="size-16" aria-hidden="true" />
				</span>
			{/if}
		</div>
		<div class="flex max-w-3xl flex-col gap-4">
			<h1 class="text-4xl font-bold">{person.name}</h1>
			<dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-md">
				{#if person.knownForDepartment !== undefined}
					<dt class="text-muted">{m.person_known_for()}</dt>
					<dd>{person.knownForDepartment}</dd>
				{/if}
				{#if person.birthday !== undefined}
					<dt class="text-muted">{m.person_born()}</dt>
					<dd>
						{formatDate(person.birthday)}
						{#if person.deathday === undefined && age !== undefined}
							({m.person_age({ age: String(age) })})
						{/if}
						{#if person.placeOfBirth !== undefined}
							<span class="block text-fg-2">{person.placeOfBirth}</span>
						{/if}
					</dd>
				{/if}
				{#if person.deathday !== undefined}
					<dt class="text-muted">{m.person_died()}</dt>
					<dd>
						{formatDate(person.deathday)}
						{#if age !== undefined}({m.person_age({ age: String(age) })}){/if}
					</dd>
				{/if}
			</dl>
			{#if person.links.length > 0}
				<ul class="flex flex-wrap gap-2" aria-label={m.person_links()}>
					{#each person.links as link (link.site)}
						<li>
							<a
								href={link.url}
								target="_blank"
								rel="external noopener noreferrer"
								class={buttonVariants({ variant: 'tint', size: 'lg' })}
							>
								{SITE_NAMES[link.site]()}
								<ExternalIcon aria-hidden="true" />
								<span class="sr-only">{m.opens_externally()}</span>
							</a>
						</li>
					{/each}
				</ul>
			{/if}
			{#if person.biography !== undefined}
				<div class="flex flex-col items-start gap-2">
					<p
						id="biography"
						{@attach measureBiography}
						class={[
							'max-w-prose text-lg whitespace-pre-line text-fg-2 select-text',
							!biographyOpen && 'line-clamp-6'
						]}
					>
						{person.biography}
					</p>
					{#if biographyCut || biographyOpen}
						<Button
							variant="link"
							size="md"
							aria-controls="biography"
							aria-expanded={biographyOpen}
							onclick={() => (biographyOpen = !biographyOpen)}
						>
							{biographyOpen ? m.action_read_less() : m.action_read_more()}
						</Button>
					{/if}
				</div>
			{/if}
		</div>
	</div>

	{#if person.credits.length > 0}
		<section class="reveal-on-scroll flex flex-col gap-4" aria-labelledby="credits-heading">
			<h2 id="credits-heading" class="text-xl font-semibold">{m.person_credits()}</h2>
			<ul
				class="grid grid-cols-[repeat(auto-fill,minmax(min(9rem,40vw),1fr))] gap-x-4 gap-y-6 lg:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
			>
				{#each credits as credit (`${credit.title.kind}:${String(credit.title.id)}`)}
					<li>
						<TitleCard
							elementId={`${creditsId}-${credit.title.kind}-${String(credit.title.id)}`}
							title={credit.title}
							sizes={SIZES}
							note={credit.roles.length === 0 ? undefined : credit.roles.join(', ')}
						/>
					</li>
				{/each}
			</ul>
			{#if shownCredits < person.credits.length}
				<Button
					variant="tint"
					size="lg"
					class="self-center"
					onclick={() => (shownCredits += CREDITS_STEP)}
				>
					{m.action_show_more()}
				</Button>
			{/if}
		</section>
	{/if}
</article>
