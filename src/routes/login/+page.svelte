<script lang="ts">
  import { signIn } from "@auth/sveltekit/client";

  const handleSignIn = async () => {
    await signIn("spotify", { redirectTo: "/user/profile" });
  };
</script>

<div class="flex h-screen w-screen items-center justify-center">
  <button onclick={handleSignIn}>Log in</button>
</div>
