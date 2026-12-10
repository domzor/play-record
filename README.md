# Play Record

A small personal web page that shows my own top artists, top tracks and recently played tracks, fetched live from the Spotify Web API. It is a hobby project, not affiliated with or endorsed by Spotify.

Built with SvelteKit, deployed on Vercel. There is no login and no database: the server uses a single long-lived refresh token to read one account's data on request. The app keeps no persistent copy; responses may be cached by the CDN for five minutes.

## What it shows

Separate pages, all linking back to Spotify with unaltered artwork:

- `/` – profile name and avatar, plus the last 20 played tracks
- `/top-artists` and `/top-tracks` – last 4 weeks, 6 months or year, via `?range=short_term|medium_term|long_term` (default 6 months); the nav keeps the chosen range when switching between them

Responses are cached at the CDN for five minutes to reduce Spotify API usage.

## Running it

Spotify's Personal tier only allows an app to be used by its owner and up to five added users, so each instance is single-owner: you create your own Spotify app and authorize it once.

### Prerequisites

- Node.js 22.17 or newer
- A Spotify Premium account (required by Spotify for the owner of a Personal-tier app)
- A Spotify app from the [developer dashboard](https://developer.spotify.com/dashboard) with the redirect URI `http://127.0.0.1:5173/callback` (Spotify requires a loopback IP address, not `localhost`)

### Setup

```sh
npm install
cp .env.example .env
```

Fill in `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` in `.env`, then get a refresh token:

```sh
npm run token
```

Open the printed URL, approve access, and add the printed `SPOTIFY_REFRESH_TOKEN=...` line to `.env`.

```sh
npm run dev
```

The page is served at <http://127.0.0.1:5173>.

### Deploying to Vercel

Import the repository as a Vercel project (the SvelteKit preset works out of the box) and set `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` and `SPOTIFY_REFRESH_TOKEN` as environment variables. `SPOTIFY_REDIRECT_URI` is only used by the local token script.

### Refresh token expiry

Spotify refresh tokens expire six months after authorization and cannot be renewed automatically. When the token expires, the page shows a message that access needs to be re-authorized. To renew it:

1. Run `npm run token` and approve access.
2. Update `SPOTIFY_REFRESH_TOKEN` in `.env` and in the Vercel environment variables, then redeploy.
3. Record the new date: `gh variable set SPOTIFY_AUTHORIZED_AT --body "$(date +%F)"`.

A monthly [GitHub Action](.github/workflows/token-reminder.yml) reads the `SPOTIFY_AUTHORIZED_AT` repository variable and opens an issue assigned to the repository owner once the token is about five months old.

## Scripts

| Command         | Description                                 |
| --------------- | ------------------------------------------- |
| `npm run dev`   | Start the dev server                        |
| `npm run build` | Production build (needs the env vars above) |
| `npm run check` | Type-check with svelte-check                |
| `npm run lint`  | Check formatting with Prettier              |
| `npm run token` | Authorize with Spotify and print a token    |

## Notes

- Spotify's [Developer Terms](https://developer.spotify.com/terms) and [Policy](https://developer.spotify.com/policy) apply: attribute Spotify content, link back to it, don't store it, and don't build derived listening statistics.

## License

[MIT](LICENSE)
