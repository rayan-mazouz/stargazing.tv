<!--
@component
A platform's logo, decorative (the platform's name is always written next to it).
-->
<script lang="ts">
	import AndroidIcon from '~icons/mingcute/android-2-fill';
	import AppleIcon from '~icons/mingcute/apple-fill';
	import LinuxIcon from '~icons/mingcute/linux-fill';
	import WindowsIcon from '~icons/mingcute/windows-fill';
	import type { Platform } from '@stargazing/releases/release-manifest';

	let { platform, class: className = '' }: { platform: Platform; class?: string } = $props();

	const icons = { windows: WindowsIcon, macos: AppleIcon, linux: LinuxIcon, android: AndroidIcon };
	const Icon = $derived(icons[platform]);
</script>

<Icon class={className} aria-hidden="true" />
