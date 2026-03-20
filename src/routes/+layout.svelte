<script lang="ts">
  import "./layout.css";
  import favicon from "$lib/assets/favicon.svg";
  import { signOut } from "@auth/sveltekit/client";
  import { page } from "$app/state";

  let { children } = $props();

  const handleSignOut = async () => {
    await signOut({ redirect: true, redirectTo: "/" });
  };
</script>

<svelte:head><link rel="icon" href={favicon} /></svelte:head>

<nav class="mb-2 flex gap-2">
  <a href="/">Home</a>
  <a href="/user/profile">Profile</a>
  <div class="ml-auto flex gap-2">
    {#if page.data.session}
      <span>Signed in as {page.data.session.user.name}</span>
      <button onclick={handleSignOut}>Sign out</button>
    {:else}
      <a href="/login">Sign In with Spotify</a>
    {/if}
  </div>
</nav>
{@render children()}
