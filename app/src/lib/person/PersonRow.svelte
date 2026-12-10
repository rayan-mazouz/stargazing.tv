<!--
@component
A row of people under its heading, scrolling sideways: a title's cast. The list is short (the
catalog keeps at most 50), so it renders whole. Entering the row with the arrows focuses the
person last focused in it (see `spatial-navigation`).
-->
<script lang="ts">
	import type { ImagePath } from '#lib/catalog/images.ts';
	import type { TmdbId } from '#lib/catalog/ids.ts';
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

	const headingId = $props.id();
</script>

<section aria-labelledby={headingId} class="reveal-on-scroll flex flex-col gap-1">
	<h2 id={headingId} class="px-4 text-xl font-semibold sm:px-8">{heading}</h2>
	<!-- The row scrolls, so it clips what overflows it: its padding leaves room on every side for a
	focused card's ring and its lift. -->
	<ul
		class="relative flex scroll-px-4 [scrollbar-width:none] gap-3 overflow-x-auto overscroll-x-contain px-4 py-4 sm:scroll-px-8 sm:gap-4 sm:px-8 pointer-coarse:snap-x"
	>
		{#each people as person (person.id)}
			<li class="w-28 shrink-0 snap-start lg:w-36">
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
</section>
