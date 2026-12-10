<script lang="ts">
  import "./layout.css";
  import favicon from "#lib/assets/favicon.svg";
  import { page } from "$app/state";

  let { children } = $props();

  // Keep the chosen time range when switching between the two top pages.
  const range = $derived(page.url.searchParams.get("range"));
  const query = $derived(range ? `?range=${encodeURIComponent(range)}` : "");
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

<header>
  <h1>Play Record</h1>
  <nav aria-label="Main">
    <ul>
      <li>
        <a href="/" aria-current={page.url.pathname === "/" ? "page" : undefined}>
          Recently played
        </a>
      </li>
      <li>
        <a
          href="/top-artists{query}"
          aria-current={page.url.pathname === "/top-artists" ? "page" : undefined}
        >
          Top artists
        </a>
      </li>
      <li>
        <a
          href="/top-tracks{query}"
          aria-current={page.url.pathname === "/top-tracks" ? "page" : undefined}
        >
          Top tracks
        </a>
      </li>
    </ul>
  </nav>
</header>

<main>
  {@render children()}
</main>

<footer>
  <p>Data and artwork from <a href="https://www.spotify.com">Spotify</a>.</p>
</footer>
