import { getTopArtists } from "#lib/server/spotify.ts";
import { loadSpotify, parseTimeRange, timeRanges } from "#lib/server/load.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, setHeaders }) => {
  const range = parseTimeRange(url);
  const artists = await loadSpotify(setHeaders, () => getTopArtists(range));
  return { range, timeRanges, artists: artists.items };
};
