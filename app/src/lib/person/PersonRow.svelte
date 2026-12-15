<!--
@component
A section of people under its heading, their cards wrapping onto as many lines as they need: a
title's cast. A long list shows its first two lines, as many people as the width fits, and a
button shows the rest (or folds them away again). Entering the section with the arrows focuses
the person last focused in it (see `spatial-navigation`).
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import type { ImagePath } from '#lib/catalog/images.ts';
	import type { TmdbId } from '#lib/catalog/ids.ts';
	import { formatInteger } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { PERSON_GRID_CLASS } from '#lib/title/card-grid.ts';
	import PersonCard from './PersonCard.svelte';

	let {
		heading,
		people
	}: {
		heading: string;
		people: readonly {
			readonly id: TmdbId;
			readonly name: string;
			readonly profilePath?: ImagePath | undefined;
			readonly role?: string | undefined;
		}[];
	} = $props();

	/** How many lines of people show before the rest are asked for. */
	const FOLDED_LINES = 2;

	const headingId = $props.id();
	let columns = $state(8);
	let expanded = $state(false);

	const folds = $derived(people.length > columns * FOLDED_LINES);
	const shown = $derived(expanded || !folds ? people : people.slice(0, columns * FOLDED_LINES));

	/** Keeps {@link columns} to the number of columns the grid lays out at its width. */
	function countColumns(grid: HTMLElement): () => void {
		const measure = (): void => {
			columns = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length);
		};
		const observer = new ResizeObserver(measure);
		observer.observe(grid);
		return () => {
			observer.disconnect();
		};
	}
</script>

<section aria-labelledby={headingId} class="flex flex-col gap-4 px-4 sm:px-8">
	<h2 id={headingId} class="text-xl font-semibold">{heading}</h2>
	<ul class={PERSON_GRID_CLASS} {@attach countColumns}>
		{#each shown as person (person.id)}
			<li>
				<PersonCard
					elementId={`${headingId}-${String(person.id)}`}
					id={person.id}
					name={person.name}
					profilePath={person.profilePath}
					role={person.role}
				/>
			</li>
		{/each}
	</ul>
	{#if folds}
		<Button
			variant="tint"
			size="lg"
			class="self-start"
			aria-expanded={expanded}
			onclick={() => {
				expanded = !expanded;
			}}
		>
			{expanded
				? m.action_show_fewer()
				: m.action_show_all_count({ count: formatInteger(people.length) })}
		</Button>
	{/if}
</section>
