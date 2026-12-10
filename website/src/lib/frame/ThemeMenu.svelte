<!--
@component
The theme menu of the header: an icon button showing the chosen mode (system, dark or light),
and a menu of the three, the chosen one checked. Choosing one calls horizon-design's
`theme.set`, which saves it and applies it to every page; the system mode follows the system's
theme.
-->
<script lang="ts">
	import { iconButtonVariants, Menu, MenuItem, theme, type ThemeMode } from 'horizon-design';
	import CheckIcon from '~icons/mingcute/check-line';
	import ComputerIcon from '~icons/mingcute/computer-line';
	import MoonIcon from '~icons/mingcute/moon-line';
	import SunIcon from '~icons/mingcute/sun-line';
	import { m } from '#lib/i18n/messages/messages.js';

	const modes = $derived([
		{ value: 'system', label: m.theme_system(), Icon: ComputerIcon },
		{ value: 'dark', label: m.theme_dark(), Icon: MoonIcon },
		{ value: 'light', label: m.theme_light(), Icon: SunIcon }
	] as const satisfies readonly { value: ThemeMode; label: string; Icon: unknown }[]);

	const CurrentIcon = $derived(
		theme.mode === 'dark' ? MoonIcon : theme.mode === 'light' ? SunIcon : ComputerIcon
	);

	function choose({ value }: { value: string }): void {
		const mode = modes.find((candidate) => candidate.value === value);
		if (mode !== undefined) void theme.set(mode.value);
	}
</script>

<Menu
	triggerClass={iconButtonVariants({ variant: 'ghost', size: 'lg' })}
	triggerLabel={m.theme_label()}
	onSelect={choose}
>
	{#snippet triggerIcon()}
		<CurrentIcon aria-hidden="true" />
	{/snippet}
	{#each modes as mode (mode.value)}
		<MenuItem value={mode.value} aria-current={mode.value === theme.mode ? 'true' : undefined}>
			<mode.Icon aria-hidden="true" />
			{mode.label}
			{#if mode.value === theme.mode}
				<CheckIcon class="ms-auto" aria-hidden="true" />
			{/if}
		</MenuItem>
	{/each}
</Menu>
