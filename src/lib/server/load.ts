import { error } from "@sveltejs/kit";
import { SpotifyApiError, SpotifyReauthorizationError } from "./spotify.ts";
import type { TimeRange } from "./spotify-types.ts";

export const timeRanges = {
  short_term: "Last 4 weeks",
  medium_term: "Last 6 months",
  long_term: "Last year",
} satisfies Record<TimeRange, string>;

export function parseTimeRange(url: URL): TimeRange {
  const requested = url.searchParams.get("range");
  return requested && Object.hasOwn(timeRanges, requested)
    ? (requested as TimeRange)
    : "medium_term";
}

/** Runs a Spotify request for a page load, turning known failures into friendly errors. */
export async function loadSpotify<T>(
  setHeaders: (headers: Record<string, string>) => void,
  request: () => Promise<T>
): Promise<T> {
  try {
    const result = await request();

    // Short CDN cache reduces Spotify API quota usage; the app keeps no persistent copy.
    setHeaders({ "cache-control": "public, max-age=0, s-maxage=300" });

    return result;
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

    if (e instanceof SpotifyApiError && e.status >= 500 && e.status <= 599) {
      console.error("Spotify page load failed after an upstream server error.", {
        status: e.status,
        message: e.message,
        reason: e.reason,
        retryAfter: e.retryAfter,
      });
      setHeaders({ "cache-control": "no-store" });
      error(503, "Spotify is temporarily unavailable. Try again shortly.");
    }

    throw e;
  }
}
