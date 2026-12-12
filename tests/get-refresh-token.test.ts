import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "vitest";

const script = fileURLToPath(new URL("../scripts/get-refresh-token.mjs", import.meta.url));
const mocks = new URL("./fixtures/token-mocks.ts", import.meta.url);

interface AuthorizationOptions {
  failGh?: boolean;
  failClipboard?: boolean;
  failOpen?: boolean;
  failOpenExit?: boolean;
  token?: string;
  browserAnswer?: string | null;
  answer?: string;
  earlyCallback?: boolean;
}

async function runAuthorization(
  t: TestContext,
  contents: string,
  {
    failGh = false,
    failClipboard = false,
    failOpen = false,
    failOpenExit = false,
    token = "new-token_123",
    browserAnswer = "n\n",
    answer = "y\n",
    earlyCallback = false,
  }: AuthorizationOptions = {}
) {
  const dir = await mkdtemp(join(tmpdir(), "spotify-token-test-"));
  t.onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, ".env"), contents);
  const gh = join(dir, "gh");
  await writeFile(
    gh,
    '#!/bin/sh\nprintf "%s\\n" "$@" > "$TEST_GH_FILE"\nif [ "$TEST_GH_FAIL" = 1 ]; then echo "gh failed" >&2; exit 1; fi\n'
  );
  await chmod(gh, 0o755);
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  await new Promise<void>((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve()))
  );

  const child = spawn(
    process.execPath,
    ["--experimental-strip-types", "--import", mocks.href, script],
    {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        SPOTIFY_CLIENT_ID: "client",
        SPOTIFY_CLIENT_SECRET: "secret",
        SPOTIFY_REDIRECT_URI: `http://127.0.0.1:${port}/callback`,
        TEST_GH_FILE: join(dir, "gh-args"),
        TEST_GH_FAIL: failGh ? "1" : "0",
        TEST_CLIPBOARD_FILE: join(dir, "clipboard"),
        TEST_CLIPBOARD_FAIL: failClipboard ? "1" : "0",
        TEST_OPEN_FILE: join(dir, "opened-url"),
        TEST_OPEN_FAIL: failOpen ? "1" : "0",
        TEST_OPEN_EXIT_FAIL: failOpenExit ? "1" : "0",
        TEST_REFRESH_TOKEN: token,
      },
    }
  );
  t.onTestFinished(() => {
    if (child.exitCode === null) child.kill();
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
  const exited = once(child, "exit");
  async function waitFor(text: string) {
    while (!stderr.includes(text)) {
      await Promise.race([
        once(child.stderr, "data"),
        exited.then(() => {
          throw new Error(`Script exited before ${text}: ${stderr}`);
        }),
      ]);
    }
  }
  await waitFor("Open the authorization URL in your browser? [Y/n]");
  const match = stderr.match(/https:\/\/accounts\.spotify\.com\/authorize\?\S+/);
  assert.ok(match, `Authorization URL missing from script output: ${stderr}`);
  const url = new URL(match[0]);
  const callbackUrl = `http://127.0.0.1:${port}/callback?code=code&state=${url.searchParams.get("state")}`;
  const earlyResponse = earlyCallback ? fetch(callbackUrl) : null;
  if (browserAnswer === null) child.stdin.end();
  else child.stdin.write(browserAnswer);
  await waitFor("Waiting for the redirect");
  const callback = await (earlyResponse ?? fetch(callbackUrl));
  if (!child.stdin.writableEnded) child.stdin.end(answer);
  const [exitCode] = await exited;
  return {
    stdout,
    stderr,
    status: callback.status,
    exitCode,
    contents: await readFile(join(dir, ".env"), "utf8"),
    ghArgs: existsSync(join(dir, "gh-args")) ? await readFile(join(dir, "gh-args"), "utf8") : null,
    clipboard: existsSync(join(dir, "clipboard"))
      ? await readFile(join(dir, "clipboard"), "utf8")
      : null,
    openedUrl: existsSync(join(dir, "opened-url"))
      ? await readFile(join(dir, "opened-url"), "utf8")
      : null,
    authorizeUrl: url.toString(),
  };
}

test(
  "exits cleanly with guidance when the callback port is occupied",
  { timeout: 10000 },
  async (t) => {
    const listener = createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    t.onTestFinished(
      () =>
        new Promise<void>((resolve, reject) =>
          listener.close((error) => (error ? reject(error) : resolve()))
        )
    );
    const address = listener.address();
    assert.ok(address && typeof address !== "string");
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", "--import", mocks.href, script],
      {
        env: {
          ...process.env,
          SPOTIFY_CLIENT_ID: "client",
          SPOTIFY_CLIENT_SECRET: "secret",
          SPOTIFY_REDIRECT_URI: `http://127.0.0.1:${address.port}/callback`,
        },
      }
    );
    t.onTestFinished(() => {
      if (child.exitCode === null) child.kill();
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    const [exitCode] = await once(child, "close");
    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.match(
      stderr,
      new RegExp(
        `Cannot start Spotify authorization: 127\\.0\\.0\\.1:${address.port} is already in use\\.`
      )
    );
    assert.match(stderr, /Stop the Vite dev server and try again\./);
    assert.doesNotMatch(
      stderr,
      /Unhandled 'error' event|Open the authorization URL|https:\/\/accounts/
    );
  }
);

test("opens the authorization URL only after confirmation", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "OTHER=value\n", { browserAnswer: "y\n" });
  assert.equal(result.openedUrl, result.authorizeUrl);
  assert.equal(result.exitCode, 0);
});

test("opens the authorization URL when the default is accepted", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "OTHER=value\n", { browserAnswer: "\n" });
  assert.equal(result.openedUrl, result.authorizeUrl);
  assert.equal(result.exitCode, 0);
});

test(
  "keeps the printed URL usable when opening the browser fails",
  { timeout: 10000 },
  async (t) => {
    const result = await runAuthorization(t, "OTHER=value\n", {
      browserAnswer: "y\n",
      failOpen: true,
    });
    assert.equal(result.openedUrl, null);
    assert.match(result.stderr, /Could not open the browser: browser unavailable/);
    assert.match(result.stderr, /Open the URL above instead/);
    assert.equal(result.stdout, "new-token_123\n");
    assert.equal(result.exitCode, 0);
  }
);

test("reports a browser launcher that exits unsuccessfully", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "OTHER=value\n", {
    browserAnswer: "y\n",
    failOpenExit: true,
  });
  assert.match(result.stderr, /Could not open the browser \(exit code 1\)/);
  assert.equal(result.exitCode, 0);
});

test(
  "accepts a manual callback while awaiting the browser prompt",
  { timeout: 10000 },
  async (t) => {
    const result = await runAuthorization(t, "OTHER=value\n", { earlyCallback: true });
    assert.equal(result.openedUrl, null);
    assert.equal(result.status, 200);
    assert.equal(result.exitCode, 0);
  }
);

test("does not open a browser without confirmation input", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "OTHER=value\n", { browserAnswer: null });
  assert.equal(result.openedUrl, null);
  assert.equal(result.ghArgs, null);
  assert.equal(result.exitCode, 0);
});

test("preserves piped answers for both prompts", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "OTHER=value\n", {
    browserAnswer: "n\ny\n",
    answer: "",
  });
  assert.equal(result.openedUrl, null);
  assert.ok(result.ghArgs);
  assert.match(result.ghArgs, /^variable\nset\nSPOTIFY_AUTHORIZED_AT\n--body\n/);
  assert.equal(result.exitCode, 0);
});

test("saves the token and updates the GitHub authorization date", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(
    t,
    "SPOTIFY_CLIENT_ID=client\r\nSPOTIFY_REFRESH_TOKEN=old\r\nOTHER=value\r\n"
  );
  assert.equal(result.stdout, "new-token_123\n");
  assert.equal(result.clipboard, "new-token_123");
  assert.match(result.stderr, /Refresh token copied to clipboard\./);
  assert.match(result.stderr, /Waiting for the redirect on .+ \.\.\.\n\nSPOTIFY_REFRESH_TOKEN:\n/);
  assert.match(
    result.stderr,
    /Please update SPOTIFY_REFRESH_TOKEN in your hosting environment before continuing\./
  );
  assert.equal(
    result.contents,
    "SPOTIFY_CLIENT_ID=client\r\nSPOTIFY_REFRESH_TOKEN=new-token_123\r\nOTHER=value\r\n"
  );
  assert.ok(result.ghArgs);
  assert.match(
    result.ghArgs,
    /^variable\nset\nSPOTIFY_AUTHORIZED_AT\n--body\n\d{4}-\d{2}-\d{2}\n$/
  );
  const date = result.ghArgs.trim().split("\n").at(-1);
  assert.ok(result.stderr.includes(`GitHub variable SPOTIFY_AUTHORIZED_AT updated to ${date}.`));
  assert.equal(result.status, 200);
  assert.equal(result.exitCode, 0);
});

test(
  "accepts an opaque token containing characters outside the previous allowlist",
  { timeout: 10000 },
  async (t) => {
    const token = "opaque:token@value";
    const result = await runAuthorization(t, "SPOTIFY_REFRESH_TOKEN=old\n", { token });
    assert.equal(result.stdout, `${token}\n`);
    assert.equal(result.clipboard, token);
    assert.equal(result.contents, `SPOTIFY_REFRESH_TOKEN=${token}\n`);
    assert.equal(result.exitCode, 0);
  }
);

test(
  "continues with the printed token when clipboard access fails",
  { timeout: 10000 },
  async (t) => {
    const result = await runAuthorization(t, "OTHER=value\n", { failClipboard: true });
    assert.equal(result.stdout, "new-token_123\n");
    assert.equal(result.clipboard, null);
    assert.match(result.stderr, /Could not copy the token to the clipboard: clipboard unavailable/);
    assert.match(result.stderr, /Use the printed token instead\./);
    assert.ok(result.ghArgs);
    assert.match(result.ghArgs, /^variable\nset\nSPOTIFY_AUTHORIZED_AT\n--body\n/);
    assert.equal(result.exitCode, 0);
  }
);

test("appends a missing token and reports GitHub failures", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "OTHER=value", { failGh: true });
  assert.equal(result.contents, "OTHER=value\nSPOTIFY_REFRESH_TOKEN=new-token_123\n");
  assert.equal(result.stdout, "new-token_123\n");
  assert.match(result.stderr, /Token saved to \.env, but failed to update SPOTIFY_AUTHORIZED_AT/);
  assert.ok(result.ghArgs);
  const date = result.ghArgs.trim().split("\n").at(-1);
  assert.ok(result.stderr.includes(`gh variable set SPOTIFY_AUTHORIZED_AT --body ${date}`));
  assert.doesNotMatch(result.stderr, /GitHub variable SPOTIFY_AUTHORIZED_AT updated/);
  assert.equal(result.status, 200);
  assert.equal(result.exitCode, 1);
});

test("does not update GitHub before deployment is confirmed", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "SPOTIFY_REFRESH_TOKEN=old\n", { answer: "n\n" });
  assert.equal(result.contents, "SPOTIFY_REFRESH_TOKEN=new-token_123\n");
  assert.equal(result.ghArgs, null);
  assert.match(
    result.stderr,
    /GitHub reminder tracks the authorization date of the token deployed/
  );
  assert.match(result.stderr, /Would you like to update the date on GitHub\? \[Y\/n\]/);
  assert.match(
    result.stderr,
    /GitHub variable not updated\. After deploying this token, run:\ngh variable set SPOTIFY_AUTHORIZED_AT --body \d{4}-\d{2}-\d{2}/
  );
  assert.equal(result.status, 200);
  assert.equal(result.exitCode, 0);
});

test("updates GitHub when the default confirmation is accepted", { timeout: 10000 }, async (t) => {
  const result = await runAuthorization(t, "SPOTIFY_REFRESH_TOKEN=old\n", { answer: "\n" });
  assert.ok(result.ghArgs);
  assert.match(result.ghArgs, /^variable\nset\nSPOTIFY_AUTHORIZED_AT\n--body\n/);
  assert.match(result.stderr, /GitHub variable SPOTIFY_AUTHORIZED_AT updated to/);
  assert.equal(result.exitCode, 0);
});

test(
  "does not update GitHub when confirmation input is unavailable",
  { timeout: 10000 },
  async (t) => {
    const result = await runAuthorization(t, "SPOTIFY_REFRESH_TOKEN=old\n", { answer: "" });
    assert.equal(result.ghArgs, null);
    assert.match(result.stderr, /GitHub variable not updated/);
    assert.equal(result.exitCode, 0);
  }
);

test(
  "rejects an invalid token without updating the environment or GitHub",
  { timeout: 10000 },
  async (t) => {
    const result = await runAuthorization(t, "SPOTIFY_REFRESH_TOKEN=old\n", { token: "" });
    assert.equal(result.contents, "SPOTIFY_REFRESH_TOKEN=old\n");
    assert.equal(result.stdout, "");
    assert.equal(result.ghArgs, null);
    assert.match(result.stderr, /Spotify did not return a valid refresh token/);
    assert.equal(result.status, 500);
    assert.equal(result.exitCode, 1);
  }
);
