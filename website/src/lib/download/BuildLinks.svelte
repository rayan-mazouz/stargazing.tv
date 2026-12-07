<!--
@component
The download links of one platform's builds: each names its kind and architecture, with its
size, and points at the file in the releases repository. As many columns as fit at 18 rem each,
so a label is never cut short in a narrow card. With `emphasized`, the first (the
platform's main build, its installer) is the page's primary action.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
	import { downloadUrl } from '#lib/releases/download-url.ts';
	import type { ReleaseBuild } from '#lib/releases/release-manifest.ts';
	import { buildLabel, formatSize } from './release-builds.ts';

	let {
		repository,
		release,
		builds,
		emphasized = false
	}: {
		/** The repository whose releases hold the builds. */
		repository: ReleasesRepository;
		/** The release's version, which names its tag. */
		release: string;
		/** The builds, in the order shown. */
		builds: readonly ReleaseBuild[];
		/** Whether the first build is the page's primary action. */
		emphasized?: boolean;
	} = $props();
</script>

<ul class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2">
	{#each builds as build, index (build.file)}
		<li class="flex">
			<a
				href={downloadUrl(repository, release, build.file)}
				class={buttonVariants({
					variant: emphasized && index === 0 ? 'primary' : 'default',
					size: 'lg',
					className: 'min-h-12 flex-1 justify-start'
				})}
			>
				<DownloadIcon aria-hidden="true" />
				<span class="truncate">{buildLabel(build)}</span>
				<span class="ms-auto shrink-0 font-normal opacity-80">{formatSize(build.size)}</span>
			</a>
		</li>
	{/each}
</ul>
