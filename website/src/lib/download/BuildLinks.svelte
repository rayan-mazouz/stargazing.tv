<!--
@component
The download links of one platform's builds: each names its kind and architecture, with its
size, and points at the file in the download bucket, under the app path the invite code led to. As
many columns as fit at 18 rem each, and a label too long for its button wraps onto more lines,
never cut short (its end, the architecture, tells two builds apart). With `emphasized`, the first (the
platform's main build, its installer) is the page's primary action.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
	import { downloadUrl } from '#lib/releases/download-url.ts';
	import type { AppPath } from '@stargazing/releases/app-path';
	import type { ReleaseBuild } from '@stargazing/releases/release-manifest';
	import { buildLabel, formatSize } from './release-builds.ts';

	let {
		origin,
		appPath,
		release,
		builds,
		emphasized = false
	}: {
		/** The origin of the bucket that holds the builds. */
		origin: DownloadOrigin;
		/** The bucket's folder of the releases, which the invite code led to. */
		appPath: AppPath;
		/** The release's version, which names its folder in the bucket. */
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
				href={downloadUrl(origin, appPath, release, build.file)}
				class={buttonVariants({
					variant: emphasized && index === 0 ? 'primary' : 'default',
					size: 'lg',
					className:
						'h-auto min-h-control-lg flex-1 justify-start py-2 text-start whitespace-normal'
				})}
			>
				<DownloadIcon aria-hidden="true" />
				<!-- Wrapped, never cut: the end of a label (the architecture) tells two builds apart. -->
				<span class="min-w-0 break-words">{buildLabel(build)}</span>
				<span class="ms-auto shrink-0 font-normal opacity-80">{formatSize(build.size)}</span>
			</a>
		</li>
	{/each}
</ul>
