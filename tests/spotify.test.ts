import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { isHttpError } from "@sveltejs/kit";

afterEach(() => {
  vi.useRealTimers();
});

vi.mock("$app/env/private", () => ({
  SPOTIFY_CLIENT_ID: "test",
  SPOTIFY_CLIENT_SECRET: "test",
  SPOTIFY_REFRESH_TOKEN: "test",
}));

async function loadSpotify() {
  vi.resetModules();
  return import("../src/lib/server/spotify.ts");
}

const tokenResponse = (token: string) => Response.json({ access_token: token, expires_in: 3600 });
const profile = { id: "test-profile" };
const plays = { items: [{ track: { name: "test-track" } }] };

test("a cold load shares one refresh and warm loads reuse the cached token", async () => {
  const spotify = await loadSpotify();
  const refresh = Promise.withResolvers<Response>();
  let tokenCalls = 0;
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
    const url = String(input);
    if (url.includes("accounts.spotify.com")) {
      tokenCalls++;
      return refresh.promise;
    }
    apiCalls++;
    assert.equal(new Headers(options?.headers).get("Authorization"), `Bearer token-${tokenCalls}`);
    return Response.json(url.endsWith("/me") ? profile : plays);
  });

  const coldLoad = Promise.all([spotify.getProfile(), spotify.getRecentlyPlayed(20)]);
  assert.equal(tokenCalls, 1);
  assert.equal(apiCalls, 0);
  refresh.resolve(tokenResponse("token-1"));
  assert.deepEqual(await coldLoad, [profile, plays]);
  assert.equal(apiCalls, 2);

  assert.deepEqual(await Promise.all([spotify.getProfile(), spotify.getRecentlyPlayed(20)]), [
    profile,
    plays,
  ]);
  assert.equal(tokenCalls, 1);
  assert.equal(apiCalls, 4);
});

test("concurrent requests share a refresh when the cached token expires", async () => {
  const spotify = await loadSpotify();
  let now = 1_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const refresh = Promise.withResolvers<Response>();
  let tokenCalls = 0;
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
    const url = String(input);
    if (url.includes("accounts.spotify.com")) {
      tokenCalls++;
      return tokenCalls === 1 ? tokenResponse("token-1") : refresh.promise;
    }
    apiCalls++;
    assert.equal(new Headers(options?.headers).get("Authorization"), `Bearer token-${tokenCalls}`);
    return Response.json(url.endsWith("/me") ? profile : plays);
  });

  assert.deepEqual(await spotify.getProfile(), profile);
  assert.equal(tokenCalls, 1);
  assert.equal(apiCalls, 1);
  now += 3_600_000;

  const expiredLoad = Promise.all([spotify.getProfile(), spotify.getRecentlyPlayed(20)]);
  assert.equal(tokenCalls, 2);
  assert.equal(apiCalls, 1);
  refresh.resolve(tokenResponse("token-2"));
  assert.deepEqual(await expiredLoad, [profile, plays]);
  assert.equal(tokenCalls, 2);
  assert.equal(apiCalls, 3);
});

test("a shared refresh failure reaches all callers and the next load can retry", async () => {
  const spotify = await loadSpotify();
  vi.useFakeTimers();
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  let tokenCalls = 0;
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("accounts.spotify.com")) {
      tokenCalls++;
      return tokenCalls <= 3
        ? Response.json({ error: "temporarily_unavailable" }, { status: 503 })
        : tokenResponse("recovered-token");
    }
    apiCalls++;
    return Response.json(url.endsWith("/me") ? profile : plays);
  });

  const pending = Promise.allSettled([spotify.getProfile(), spotify.getRecentlyPlayed(20)]);
  await vi.runAllTimersAsync();
  const results = await pending;
  assert.equal(tokenCalls, 3);
  assert.equal(warning.mock.calls.length, 2);
  assert.equal(apiCalls, 0);
  for (const result of results) {
    assert.equal(result.status, "rejected");
    assert.ok(result.reason instanceof spotify.SpotifyApiError);
    assert.equal(result.reason.status, 503);
  }
  assert.deepEqual(await Promise.all([spotify.getProfile(), spotify.getRecentlyPlayed(20)]), [
    profile,
    plays,
  ]);
  assert.equal(tokenCalls, 4);
  assert.equal(apiCalls, 2);
});

test.each([500, 502, 503, 504])(
  "recently played recovers from %i with bounded exponential backoff",
  async (status) => {
    const spotify = await loadSpotify();
    const { loadSpotify: loadPage } = await import("../src/lib/server/load.ts");
    vi.useFakeTimers();
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    const setHeaders = vi.fn();
    let tokenCalls = 0;
    let profileCalls = 0;
    let playsCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("accounts.spotify.com")) {
        tokenCalls++;
        return tokenResponse("token");
      }
      if (url.endsWith("/me")) {
        profileCalls++;
        return Response.json(profile);
      }
      playsCalls++;
      return playsCalls <= 2
        ? new Response("Service unavailable", { status })
        : Response.json(plays);
    });

    const pending = loadPage(setHeaders, () =>
      Promise.all([spotify.getProfile(), spotify.getRecentlyPlayed(20)])
    );
    await vi.advanceTimersByTimeAsync(249);
    assert.equal(playsCalls, 1);
    await vi.advanceTimersByTimeAsync(1);
    assert.equal(playsCalls, 2);
    await vi.advanceTimersByTimeAsync(499);
    assert.equal(playsCalls, 2);
    await vi.advanceTimersByTimeAsync(1);
    assert.deepEqual(await pending, [profile, plays]);
    assert.equal(playsCalls, 3);
    assert.equal(profileCalls, 1);
    assert.equal(tokenCalls, 1);
    assert.equal(warning.mock.calls.length, 2);
    assert.deepEqual(setHeaders.mock.calls, [
      [{ "cache-control": "public, max-age=0, s-maxage=300" }],
    ]);
  }
);

test("persistent upstream failures return an uncached friendly 503 and log the final error", async () => {
  const spotify = await loadSpotify();
  const { loadSpotify: loadPage } = await import("../src/lib/server/load.ts");
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const setHeaders = vi.fn();
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input).includes("accounts.spotify.com")) {
      return tokenResponse("token");
    }
    apiCalls++;
    return Response.json(
      { error: { message: "Upstream failure", reason: "server_error" } },
      { status: 503 }
    );
  });

  const rejected = assert.rejects(
    loadPage(setHeaders, () => spotify.getRecentlyPlayed(20)),
    (e) =>
      isHttpError(e, 503) &&
      e.body.message === "Spotify is temporarily unavailable. Try again shortly."
  );
  await vi.runAllTimersAsync();
  await rejected;
  assert.equal(apiCalls, 3);
  assert.deepEqual(setHeaders.mock.calls, [[{ "cache-control": "no-store" }]]);
  assert.deepEqual(log.mock.calls, [
    [
      "Spotify page load failed after an upstream server error.",
      { status: 503, message: "Upstream failure", reason: "server_error", retryAfter: null },
    ],
  ]);
});

test.each([401, 403, 429, 501])("status %i does not trigger transient retries", async (status) => {
  const spotify = await loadSpotify();
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  let tokenCalls = 0;
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input).includes("accounts.spotify.com")) {
      tokenCalls++;
      return tokenResponse(`token-${tokenCalls}`);
    }
    apiCalls++;
    return Response.json({ error: { message: "Failure" } }, { status });
  });

  await assert.rejects(
    spotify.getRecentlyPlayed(),
    (e) => e instanceof spotify.SpotifyApiError && e.status === status
  );
  assert.equal(apiCalls, status === 401 ? 2 : 1);
  assert.equal(tokenCalls, status === 401 ? 2 : 1);
  assert.equal(warning.mock.calls.length, 0);
});

test("a shared token refresh recovers from a transient failure", async () => {
  const spotify = await loadSpotify();
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  let tokenCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("accounts.spotify.com")) {
      return ++tokenCalls === 1
        ? new Response("Service unavailable", { status: 503 })
        : tokenResponse("recovered-token");
    }
    return Response.json(url.endsWith("/me") ? profile : plays);
  });

  const pending = Promise.all([spotify.getProfile(), spotify.getRecentlyPlayed()]);
  await vi.runAllTimersAsync();
  assert.deepEqual(await pending, [profile, plays]);
  assert.equal(tokenCalls, 2);
});

test("a delayed 401 does not invalidate a token refreshed by another request", async () => {
  const spotify = await loadSpotify();
  const delayed401 = Promise.withResolvers<Response>();
  let tokenCalls = 0;
  let rejectOldToken = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
    const url = String(input);
    const authorization = new Headers(options?.headers).get("Authorization");
    if (url.includes("accounts.spotify.com")) {
      return tokenResponse(`token-${++tokenCalls}`);
    }
    if (rejectOldToken && authorization === "Bearer token-1") {
      return url.endsWith("/me")
        ? Response.json({ error: { message: "Expired token" } }, { status: 401 })
        : delayed401.promise;
    }
    assert.equal(authorization, `Bearer token-${tokenCalls}`);
    return Response.json(url.endsWith("/me") ? profile : plays);
  });

  await spotify.getProfile();
  rejectOldToken = true;
  const profileRequest = spotify.getProfile();
  const playsRequest = spotify.getRecentlyPlayed(20);
  assert.deepEqual(await profileRequest, profile);
  assert.equal(tokenCalls, 2);
  delayed401.resolve(Response.json({ error: { message: "Expired token" } }, { status: 401 }));
  assert.deepEqual(await playsRequest, plays);
  assert.equal(tokenCalls, 2);
});
