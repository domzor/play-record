<script lang="ts">
  import RangeNav from "#lib/RangeNav.svelte";

  let { data } = $props();
</script>

<svelte:head>
  <title>Top tracks · Play Record</title>
</svelte:head>

<h2>Top tracks</h2>
<RangeNav ranges={data.timeRanges} current={data.range} />
<ol>
  {#each data.tracks as track (track.id)}
    <li>
      {#if track.album.images[0]}
        <img src={track.album.images[0].url} alt="" width="64" height="64" />
      {/if}
      <a href={track.external_urls.spotify}>{track.name}</a>
      by {track.artists.map((artist) => artist.name).join(", ")}
    </li>
  {/each}
</ol>
