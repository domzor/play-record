<script lang="ts">
  import type { PageProps } from "../profile/$types";
  import { page } from "$app/state";

  let { data }: PageProps = $props();
</script>

{#if page.data.session}
  <h1>{page.data.session.user.name}'s profile</h1>

  <h2>Profile</h2>
  <pre>{JSON.stringify(data.profile)}</pre>

  <h2>Top artists</h2>
  <pre>{JSON.stringify(data.topArtists)}</pre>

  <h2>Top tracks</h2>
  <pre>{JSON.stringify(data.topTracks)}</pre>
{/if}
