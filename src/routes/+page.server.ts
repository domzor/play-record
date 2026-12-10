import { getProfile, getRecentlyPlayed } from "#lib/server/spotify.ts";
import { loadSpotify } from "#lib/server/load.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ setHeaders }) => {
  const [profile, recentlyPlayed] = await loadSpotify(setHeaders, () =>
    Promise.all([getProfile(), getRecentlyPlayed(20)])
  );
  return { profile, plays: recentlyPlayed.items };
};
