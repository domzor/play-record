import assert from "node:assert/strict";
import { test, vi } from "vitest";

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
  let tokenCalls = 0;
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("accounts.spotify.com")) {
      tokenCalls++;
      return tokenCalls === 1
        ? Response.json({ error: "temporarily_unavailable" }, { status: 503 })
        : tokenResponse("recovered-token");
    }
    apiCalls++;
    return Response.json(url.endsWith("/me") ? profile : plays);
  });

  const results = await Promise.allSettled([spotify.getProfile(), spotify.getRecentlyPlayed(20)]);
  assert.equal(tokenCalls, 1);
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
  assert.equal(tokenCalls, 2);
  assert.equal(apiCalls, 2);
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
