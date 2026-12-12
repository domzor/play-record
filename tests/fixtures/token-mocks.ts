import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "open") {
      return {
        url: new URL("./token-browser.ts", import.meta.url).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

globalThis.fetch = async (input, options) => {
  const request = new Request(input, options);
  assert.equal(request.url, "https://accounts.spotify.com/api/token");
  assert.equal(request.method, "POST");
  return Response.json({ refresh_token: process.env.TEST_REFRESH_TOKEN });
};
