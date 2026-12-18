<!--
@component
One on-or-off setting, in Settings and on the welcome screen: a switch with its name, and a hint
under it when the name alone doesn't say what it does.
-->
<script lang="ts">
	import { Switch } from 'horizon-design';

	let {
		label,
		hint,
		get,
		set
	}: {
		label: string;
		hint?: string;
		get: () => boolean;
		set: (value: boolean) => void;
	} = $props();
</script>

<Switch size="lg" class="flex-row-reverse justify-between gap-6 p-4" bind:checked={get, set}>
	<span class="flex flex-col gap-1">
		<span class="text-md font-medium">{label}</span>
		{#if hint !== undefined}
			<span class="text-sm text-muted">{hint}</span>
		{/if}
	</span>
</Switch>
