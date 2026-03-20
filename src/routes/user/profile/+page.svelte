<script lang="ts">
  import type { PageProps } from "../profile/$types";

  let { data }: PageProps = $props();
</script>

<pre>{JSON.stringify(data, null, 2)}</pre>
