<!--
@component
`horizon-design`'s `Alert`, for the banners of the app's frame that rarely show (storage not
saving, backups failing, an update, a room's problem): each loads it on demand, inside its live
region, so the first screen doesn't carry the alert's code, which nothing else of it uses.
-->
<script lang="ts">
	import { Alert } from 'horizon-design';
	import type { ComponentProps } from 'svelte';

	let props: ComponentProps<typeof Alert> = $props();
</script>

<Alert {...props} />
