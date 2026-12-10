import { getTopTracks } from "#lib/server/spotify.ts";
import { loadSpotify, parseTimeRange, timeRanges } from "#lib/server/load.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, setHeaders }) => {
  const range = parseTimeRange(url);
  const tracks = await loadSpotify(setHeaders, () => getTopTracks(range));
  return { range, timeRanges, tracks: tracks.items };
};
