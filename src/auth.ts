import { SvelteKitAuth } from "@auth/sveltekit";
import Spotify from "@auth/sveltekit/providers/spotify";

export const { handle, signIn, signOut } = SvelteKitAuth({
  providers: [
    Spotify({
      authorization:
        "https://accounts.spotify.com/authorize?" +
        new URLSearchParams({
          scope: "user-top-read user-read-recently-played",
        }),
    }),
  ],
  trustHost: true,
  callbacks: {
    async jwt({ token, account }) {
      if (account) {
        token.accessToken = account.access_token;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.accessToken) {
        session.accessToken = token.accessToken as string;
      }
      return session;
    },
  },
});
