// One-time (and every ~6 months) authorization to obtain a Spotify refresh token.
// Run with `npm run token`; reads SPOTIFY_* values from .env.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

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

const server = createServer(async (request, response) => {
  const url = new URL(request.url, redirect.origin);
  if (url.pathname !== redirect.pathname) {
    response.writeHead(404).end();
    return;
  }

  const finish = (status, message) => {
    response.writeHead(status, { "Content-Type": "text/plain" }).end(message);
    server.close();
  };

  if (url.searchParams.get("state") !== state) {
    finish(400, "State mismatch. Run the script again.");
    process.exitCode = 1;
    return;
  }

  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  if (error || !code) {
    finish(400, `Authorization failed: ${error ?? "no code returned"}`);
    console.error(`Authorization failed: ${error ?? "no code returned"}`);
    process.exitCode = 1;
    return;
  }

  try {
    const { refresh_token } = await exchange(code);
    finish(200, "Authorized. You can close this tab and return to the terminal.");
    console.log("\nAdd this to your .env and to your hosting environment variables:\n");
    console.log(`SPOTIFY_REFRESH_TOKEN=${refresh_token}\n`);
    console.log(
      "It expires in 6 months. Record the authorization date for the reminder workflow:\n"
    );
    console.log(`gh variable set SPOTIFY_AUTHORIZED_AT --body "$(date +%F)"\n`);
  } catch (e) {
    finish(500, "Token exchange failed. See the terminal.");
    console.error(`Token exchange failed: ${e.message}`);
    process.exitCode = 1;
  }
});

server.listen(Number(redirect.port), redirect.hostname, () => {
  console.log("Open this URL in your browser and approve access:\n");
  console.log(`${authorizeUrl}\n`);
  console.log(`Waiting for the redirect on ${SPOTIFY_REDIRECT_URI} ...`);
});
