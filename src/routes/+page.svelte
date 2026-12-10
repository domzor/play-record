<script lang="ts">
  let { data } = $props();
  const profile = $derived(data.profile);
</script>

<svelte:head>
  <title>Recently played · Play Record</title>
</svelte:head>

<section aria-label="Profile">
  {#if profile.images[0]}
    <img src={profile.images[0].url} alt="" width="64" height="64" />
  {/if}
  <p>
    {#if profile.external_urls.spotify}
      <a href={profile.external_urls.spotify}>{profile.display_name ?? profile.id}</a>
    {:else}
      {profile.display_name ?? profile.id}
    {/if}
  </p>
</section>

<h2>Recently played</h2>
<ol>
  {#each data.plays as { track, played_at } (played_at)}
    <li>
      {#if track.album.images[0]}
        <img src={track.album.images[0].url} alt="" width="64" height="64" />
      {/if}
      <a href={track.external_urls.spotify}>{track.name}</a>
      by {track.artists.map((artist) => artist.name).join(", ")}
      <time datetime={played_at}>{played_at}</time>
    </li>
  {/each}
</ol>
