import { error } from "@sveltejs/kit";
import {
  SpotifyApiError,
  SpotifyReauthorizationError,
  getProfile,
  getRecentlyPlayed,
  getTopArtists,
  getTopTracks,
} from "#lib/server/spotify.ts";
import type { TimeRange } from "#lib/server/spotify-types.ts";
import type { PageServerLoad } from "./$types";

const timeRanges = {
  short_term: "Last 4 weeks",
  medium_term: "Last 6 months",
  long_term: "Last year",
} satisfies Record<TimeRange, string>;

export const load: PageServerLoad = async ({ url, setHeaders }) => {
  const requested = url.searchParams.get("range");
  const range: TimeRange =
    requested && requested in timeRanges ? (requested as TimeRange) : "medium_term";

  try {
    const [profile, topArtists, topTracks, recentlyPlayed] = await Promise.all([
      getProfile(),
      getTopArtists(range),
      getTopTracks(range),
      getRecentlyPlayed(),
    ]);

    // Short CDN cache keeps Spotify API quota usage low; nothing is stored by the app.
    setHeaders({ "cache-control": "public, max-age=0, s-maxage=300" });

    return {
      range,
      timeRanges,
      profile,
      topArtists: topArtists.items,
      topTracks: topTracks.items,
      recentlyPlayed: recentlyPlayed.items,
    };
  } catch (e) {
    if (e instanceof SpotifyReauthorizationError) {
      error(503, "Spotify access has expired and needs to be re-authorized.");
    }
    if (e instanceof SpotifyApiError && e.status === 429) {
      error(
        503,
        e.reason === "QUOTA_EXCEEDED"
          ? "Spotify API quota exceeded. Try again later."
          : "Spotify is rate limiting requests. Try again shortly."
      );
    }
    throw e;
  }
};
