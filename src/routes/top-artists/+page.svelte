<script lang="ts">
  import RangeNav from "#lib/RangeNav.svelte";

  let { data } = $props();
</script>

<svelte:head>
  <title>Top artists · Play Record</title>
</svelte:head>

<h2>Top artists</h2>
<RangeNav ranges={data.timeRanges} current={data.range} />
<ol>
  {#each data.artists as artist (artist.id)}
    <li>
      {#if artist.images[0]}
        <img src={artist.images[0].url} alt="" width="64" height="64" />
      {/if}
      <a href={artist.external_urls.spotify}>{artist.name}</a>
    </li>
  {/each}
</ol>
