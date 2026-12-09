<!--
@component
How to install the app on one platform, step by step, including how to get past the system's
warning about an app from outside its store (Windows SmartScreen, macOS Gatekeeper, Android's
"unknown apps"), and on Android TV, through a downloader app; and where to find the app
afterwards.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import type { Platform } from '@stargazing/releases/release-manifest';

	let { platform }: { platform: Platform } = $props();

	const steps = $derived.by((): readonly string[] => {
		switch (platform) {
			case 'windows':
				return [
					m.install_windows_choose(),
					m.install_windows_smartscreen(),
					m.install_windows_done()
				];
			case 'macos':
				return [m.install_macos_choose(), m.install_macos_drag(), m.install_macos_gatekeeper()];
			case 'linux':
				return [m.install_linux_deb(), m.install_linux_rpm(), m.install_linux_find()];
			case 'android':
				return [
					m.install_android_download(),
					m.install_android_unknown_apps(),
					m.install_android_tv(),
					m.install_android_find()
				];
			default: {
				const unknown: never = platform;
				return unknown;
			}
		}
	});
</script>

<ol
	class="flex list-decimal flex-col gap-2 ps-5 text-md text-fg-2 marker:font-semibold marker:text-muted"
>
	{#each steps as step (step)}
		<li class="ps-1">{step}</li>
	{/each}
</ol>
