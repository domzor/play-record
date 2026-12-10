<script lang="ts">
  let { data } = $props();
</script>

<svelte:head>
  <title>play-record</title>
</svelte:head>

<header>
  <h1>play-record</h1>
  <p>
    {#if data.profile.external_urls.spotify}
      <a href={data.profile.external_urls.spotify}>
        {data.profile.display_name ?? data.profile.id}
      </a>
    {:else}
      {data.profile.display_name ?? data.profile.id}
    {/if}
  </p>
  {#if data.profile.images[0]}
    <img src={data.profile.images[0].url} alt="" width="64" height="64" />
  {/if}
</header>

<main>
  <nav aria-label="Time range">
    <ul>
      {#each Object.entries(data.timeRanges) as [value, label] (value)}
        <li>
          <a href="?range={value}" aria-current={value === data.range ? "true" : undefined}>
            {label}
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <section>
    <h2>Top artists</h2>
    <ol>
      {#each data.topArtists as artist (artist.id)}
        <li>
          {#if artist.images[0]}
            <img src={artist.images[0].url} alt="" width="64" height="64" />
          {/if}
          <a href={artist.external_urls.spotify}>{artist.name}</a>
        </li>
      {/each}
    </ol>
  </section>

  <section>
    <h2>Top tracks</h2>
    <ol>
      {#each data.topTracks as track (track.id)}
        <li>
          {#if track.album.images[0]}
            <img src={track.album.images[0].url} alt="" width="64" height="64" />
          {/if}
          <a href={track.external_urls.spotify}>{track.name}</a>
          by {track.artists.map((artist) => artist.name).join(", ")}
        </li>
      {/each}
    </ol>
  </section>

  <section>
    <h2>Recently played</h2>
    <ol>
      {#each data.recentlyPlayed as { track, played_at } (played_at)}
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
  </section>
</main>

<footer>
  <p>Data and artwork from <a href="https://www.spotify.com">Spotify</a>.</p>
</footer>
