import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { register } from "node:module";
import clipboard from "clipboardy";

register(new URL("./token-loader.ts", import.meta.url), import.meta.url);

clipboard.write = async (text) => {
  if (process.env.TEST_CLIPBOARD_FAIL === "1") throw new Error("clipboard unavailable");
  assert.ok(process.env.TEST_CLIPBOARD_FILE);
  await writeFile(process.env.TEST_CLIPBOARD_FILE, text);
};

globalThis.fetch = async (input, options) => {
  const request = new Request(input, options);
  assert.equal(request.url, "https://accounts.spotify.com/api/token");
  assert.equal(request.method, "POST");
  return Response.json({ refresh_token: process.env.TEST_REFRESH_TOKEN });
};
