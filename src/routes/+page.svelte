<script lang="ts">
  import { page } from "$app/state";
</script>

{#if page.data.session}
  <p>Welcome, {page.data.session.user.name}!</p>
  <img src={page.data.session.user.image} alt="" />
{/if}
