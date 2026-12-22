import { SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN } from "$app/env/private";
import type { Artist, Page, PlayHistory, Profile, TimeRange, Track } from "./spotify-types";

const API_URL = "https://api.spotify.com/v1";
const TOKEN_URL = "https://accounts.spotify.com/api/token";

async function fetchWithRetries(url: string, options: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, options);
    if (![500, 502, 503, 504].includes(response.status) || attempt === 2) {
      return response;
    }

    const retryDelayMs = 250 * 2 ** attempt;
    console.warn("Retrying Spotify request after an upstream failure.", {
      url,
      status: response.status,
      attempt: attempt + 1,
      retryDelayMs,
    });
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  }
}

export class SpotifyApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: string | null = null,
    readonly retryAfter: number | null = null
  ) {
    super(message);
    this.name = "SpotifyApiError";
  }
}

/** The refresh token expired or was revoked; run `npm run token` again. */
export class SpotifyReauthorizationError extends SpotifyApiError {
  constructor() {
    super("The Spotify refresh token is no longer valid.", 400, "invalid_grant");
    this.name = "SpotifyReauthorizationError";
  }
}

// Held in memory only; nothing is written to disk.
let cached: { accessToken: string; expiresAt: number } | undefined;
let refreshing: Promise<string> | undefined;

async function getAccessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.accessToken;
  }

  if (!refreshing) {
    refreshing = refreshAccessToken().finally(() => {
      refreshing = undefined;
    });
  }
  return refreshing;
}

async function refreshAccessToken(): Promise<string> {
  const response = await fetchWithRetries(TOKEN_URL, {
    method: "POST",
    headers: {
      "Authorization": `Basic ${btoa(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: SPOTIFY_REFRESH_TOKEN,
    }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (body?.error === "invalid_grant") {
      throw new SpotifyReauthorizationError();
    }
    throw new SpotifyApiError(
      `Spotify token request failed: ${body?.error_description ?? body?.error ?? response.statusText}`,
      response.status
    );
  }

  const { access_token, expires_in } = await response.json();
  cached = {
    accessToken: access_token,
    expiresAt: Date.now() + expires_in * 1000,
  };
  return access_token;
}

async function get<T>(path: string, retry = true): Promise<T> {
  const accessToken = await getAccessToken();
  const response = await fetchWithRetries(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (response.status === 401 && retry) {
    if (cached?.accessToken === accessToken) {
      cached = undefined;
    }
    return get<T>(path, false);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const retryAfter = Number(response.headers.get("Retry-After")) || null;
    throw new SpotifyApiError(
      body?.error?.message ?? response.statusText,
      response.status,
      body?.error?.reason ?? null,
      retryAfter
    );
  }

  return response.json();
}

export const getProfile = () => get<Profile>("/me");

export const getTopArtists = (timeRange: TimeRange, limit = 10) =>
  get<Page<Artist>>(`/me/top/artists?time_range=${timeRange}&limit=${limit}`);

export const getTopTracks = (timeRange: TimeRange, limit = 10) =>
  get<Page<Track>>(`/me/top/tracks?time_range=${timeRange}&limit=${limit}`);

export const getRecentlyPlayed = (limit = 10) =>
  get<Page<PlayHistory>>(`/me/player/recently-played?limit=${limit}`);
