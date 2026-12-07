<!--
@component
A person in a list (a title's cast, search results): their photo, name and what they did on the
title (or what they are known for), linking to their page. Its element id, unique in the page,
lets its row remember it as the card last focused (see `spatial-navigation`).
-->
<script lang="ts">
	import UserIcon from '~icons/mingcute/user-3-line';
	import type { ImagePath } from '#lib/catalog/images.ts';
	import type { TmdbId } from '#lib/catalog/ids.ts';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { personHref } from '#lib/title/title-links.ts';

	let {
		elementId,
		id,
		name,
		profilePath,
		role
	}: {
		/** The card's element id. */
		elementId: string;
		id: TmdbId;
		name: string;
		profilePath: ImagePath | undefined;
		/** A character, a job, or what they are known for. */
		role?: string | undefined;
	} = $props();
</script>

<a
	id={elementId}
	href={personHref(id)}
	class="group relative block rounded-lg focus-visible:outline-offset-4"
>
	<span
		class="relative block aspect-2/3 overflow-hidden rounded-lg bg-surface ring-1 ring-border transition-transform duration-(--duration-base) ease-standard group-hover:scale-[1.04] group-focus-visible:scale-[1.04] effects-reduced:transition-none"
	>
		<TmdbImage
			path={profilePath}
			kind="profile"
			alt=""
			sizes="(min-width: 64rem) 9rem, 7rem"
			class="size-full object-cover"
		/>
		{#if profilePath === undefined}
			<span class="absolute inset-0 grid place-items-center text-faint">
				<UserIcon class="size-10" aria-hidden="true" />
			</span>
		{/if}
	</span>
	<span class="mt-2 block truncate text-md font-medium text-fg">{name}</span>
	{#if role !== undefined}
		<span class="line-clamp-2 text-sm text-muted">{role}</span>
	{/if}
</a>
