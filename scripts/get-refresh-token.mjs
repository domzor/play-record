// One-time (and every ~6 months) authorization to obtain a Spotify refresh token.
// Run with `npm run token`; reads SPOTIFY_* values from .env.
import { createHash, randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import clipboard from "clipboardy";
import open from "open";

const SCOPES = "user-top-read user-read-recently-played";

const { SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REDIRECT_URI } = process.env;

if (!SPOTIFY_CLIENT_ID || !SPOTIFY_CLIENT_SECRET || !SPOTIFY_REDIRECT_URI) {
  console.error(
    "SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET and SPOTIFY_REDIRECT_URI must be set in .env (see .env.example)."
  );
  process.exit(1);
}

const redirect = new URL(SPOTIFY_REDIRECT_URI);
if (redirect.protocol !== "http:" || !redirect.port) {
  console.error(
    "SPOTIFY_REDIRECT_URI must be an http loopback URL with a port, e.g. http://127.0.0.1:5173/callback"
  );
  process.exit(1);
}

const base64Url = (buffer) => buffer.toString("base64url");
const verifier = base64Url(randomBytes(64));
const challenge = base64Url(createHash("sha256").update(verifier).digest());
const state = base64Url(randomBytes(16));

const authorizeUrl = new URL("https://accounts.spotify.com/authorize");
authorizeUrl.search = new URLSearchParams({
  response_type: "code",
  client_id: SPOTIFY_CLIENT_ID,
  redirect_uri: SPOTIFY_REDIRECT_URI,
  scope: SCOPES,
  state,
  code_challenge_method: "S256",
  code_challenge: challenge,
}).toString();

async function exchange(code) {
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Authorization": `Basic ${Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: SPOTIFY_REDIRECT_URI,
      code_verifier: verifier,
    }),
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error_description ?? body.error ?? response.statusText);
  }
  return body;
}

async function saveToken(token) {
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("Spotify did not return a valid refresh token.");
  }

  const contents = await readFile(".env", "utf8");
  const entry = `SPOTIFY_REFRESH_TOKEN=${token}`;
  const pattern = /^[ \t]*(?:export[ \t]+)?SPOTIFY_REFRESH_TOKEN[ \t]*=[^\r\n]*/gm;
  const newline = contents.includes("\r\n") ? "\r\n" : "\n";
  const updated = pattern.test(contents)
    ? contents.replace(pattern, () => entry)
    : `${contents}${contents && !contents.endsWith("\n") ? newline : ""}${entry}${newline}`;
  await writeFile(".env", updated);
}

function authorizationDate() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function githubCommand(date) {
  return `gh variable set SPOTIFY_AUTHORIZED_AT --body ${date}`;
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const lines = input[Symbol.asyncIterator]();

async function ask(question, defaultYes = false) {
  process.stderr.write(question);
  const { value, done } = await lines.next();
  return !done && (defaultYes ? /^(|y|yes)$/i : /^(y|yes)$/i).test(value.trim());
}

async function confirmDeployment() {
  return ask(
    "\nThe GitHub reminder tracks the authorization date of the token deployed to your hosting environment.\n" +
      "Would you like to update the date on GitHub? [Y/n] ",
    true
  );
}

async function promptToOpenBrowser() {
  let shouldOpen = false;
  try {
    shouldOpen = await ask("Open the authorization URL in your browser? [Y/n] ", true);
  } catch (e) {
    console.error(
      `\nCould not read browser confirmation: ${e.message}\nOpen the URL above instead.`
    );
  }
  if (shouldOpen) {
    try {
      const browser = await open(authorizeUrl.toString());
      const reportFailure = (code, signal) => {
        if (code !== 0) {
          const reason = signal ? `signal ${signal}` : `exit code ${code}`;
          console.error(`\nCould not open the browser (${reason}). Open the URL above instead.`);
        }
      };
      if (browser.exitCode === null && browser.signalCode == null) {
        browser.once("close", reportFailure);
      } else {
        reportFailure(browser.exitCode, browser.signalCode);
      }
    } catch (e) {
      console.error(`\nCould not open the browser: ${e.message}\nOpen the URL above instead.`);
    }
  }
  console.error(`\nWaiting for the redirect on ${SPOTIFY_REDIRECT_URI} ...\n`);
}

async function recordAuthorizationDate(date) {
  try {
    await promisify(execFile)("gh", ["variable", "set", "SPOTIFY_AUTHORIZED_AT", "--body", date]);
  } catch (e) {
    throw new Error(
      `Token saved to .env, but failed to update SPOTIFY_AUTHORIZED_AT on GitHub: ${e.message}\n` +
        `Run this command after fixing the error:\n${githubCommand(date)}`
    );
  }
}

let processing = false;
let browserPrompt = Promise.resolve();
const server = createServer(async (request, response) => {
  const url = new URL(request.url, redirect.origin);
  if (url.pathname !== redirect.pathname) {
    response.writeHead(404).end();
    return;
  }

  if (processing) {
    response.writeHead(409).end("Authorization is already being processed.");
    return;
  }
  processing = true;
  await browserPrompt;

  const finish = (status, message) => {
    response.writeHead(status, { "Content-Type": "text/plain" }).end(message);
    server.close();
  };

  if (url.searchParams.get("state") !== state) {
    finish(400, "State mismatch. Run the script again.");
    console.error("State mismatch. Run the script again.");
    input.close();
    process.exitCode = 1;
    return;
  }

  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  if (error || !code) {
    finish(400, `Authorization failed: ${error ?? "no code returned"}`);
    console.error(`Authorization failed: ${error ?? "no code returned"}`);
    input.close();
    process.exitCode = 1;
    return;
  }

  try {
    const { refresh_token } = await exchange(code);
    const date = authorizationDate();
    await saveToken(refresh_token);
    console.error("SPOTIFY_REFRESH_TOKEN:");
    console.log(refresh_token);
    try {
      await clipboard.write(refresh_token);
      console.error("\nRefresh token copied to clipboard.");
    } catch (e) {
      console.error(
        `Could not copy the token to the clipboard: ${e.message}\nUse the printed token instead.`
      );
    }
    console.error(
      "\nPlease update SPOTIFY_REFRESH_TOKEN in your hosting environment before continuing."
    );
    finish(200, "Token saved. You can close this tab and return to the terminal.");
    if (await confirmDeployment()) {
      await recordAuthorizationDate(date);
      console.error(`\nGitHub variable SPOTIFY_AUTHORIZED_AT updated to ${date}.`);
    } else {
      console.error(
        `\nGitHub variable not updated. After deploying this token, run:\n${githubCommand(date)}`
      );
    }
  } catch (e) {
    if (!response.headersSent) {
      finish(500, "Authorization could not be completed. See the terminal.");
    }
    console.error(`Authorization could not be completed: ${e.message}`);
    process.exitCode = 1;
  } finally {
    input.close();
  }
});

server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Cannot start Spotify authorization: ${redirect.hostname}:${redirect.port} is already in use. Stop the Vite dev server and try again.`
      : `Cannot start Spotify authorization: ${error.message}`
  );
  input.close();
  process.exitCode = 1;
});

server.listen(Number(redirect.port), redirect.hostname, () => {
  console.error("Open this URL in your browser and approve access:\n");
  console.error(`${authorizeUrl}\n`);
  browserPrompt = promptToOpenBrowser();
});
