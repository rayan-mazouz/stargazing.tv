<!--
@component
The placeholder of a title card while its list loads: the poster's shape and two lines.
-->
<script lang="ts">
	import { Skeleton } from 'horizon-design';
</script>

<span class="block" aria-hidden="true">
	<Skeleton class="aspect-2/3 w-full rounded-lg" />
	<Skeleton class="mt-2 h-4 w-3/4" />
	<Skeleton class="mt-1 h-3 w-1/3" />
</span>
