# Play Record

A personal hobby project that shows my Spotify profile, top artists and tracks, and recently played tracks. Built with SvelteKit and hosted on Vercel; it is not affiliated with or endorsed by Spotify.

It's still a WIP and hasn't been styled yet.

Live site: [play-record.vercel.app](https://play-record.vercel.app/)

There's no login or database. The server uses a refresh token to read one Spotify account and doesn't persist fetched data, though responses may be cached by Vercel's CDN for five minutes.

Spotify requests returning 500, 502, 503, or 504 are retried twice, after 250 ms and 500 ms. If an upstream server error persists, the page returns a friendly 503 response without caching it. Retries and final upstream failures are logged server-side; rate limits and reauthorization errors are not retried.

## Running it

This project is configured for one Spotify account. To run your own instance, create a Spotify app and authorize your account.

### Prerequisites

- Node.js 22.17 or newer
- A Spotify app from the [developer dashboard](https://developer.spotify.com/dashboard) with the redirect URI `http://127.0.0.1:5173/callback`
- Vercel CLI (recommended; install it and run `vercel link` to link this directory to the intended project)

### Setup

```sh
npm install
cp .env.example .env
```

Add your Spotify app's client ID and client secret to `.env`, then authorize your account and get a refresh token:

```sh
npm run token
```

Start the development server:

```sh
npm run dev
```

### Deploying to Vercel

Import the repository to Vercel as a SvelteKit project and set `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, and `SPOTIFY_REFRESH_TOKEN` as environment variables. `SPOTIFY_REDIRECT_URI` is only used by the local token script.

### Re-authorizing

If the refresh token expires or is revoked, the page reports that Spotify access needs to be re-authorized. Run `npm run token` to save a new token locally. To update production, use a clean, up-to-date `main` checkout linked to the intended Vercel project and run `npm run token:deploy`. The optional monthly [GitHub Action](.github/workflows/token-reminder.yml) opens an issue when the date in `SPOTIFY_AUTHORIZED_AT` is about five months old.

## Scripts

| Command                | Description                                     |
| ---------------------- | ----------------------------------------------- |
| `npm run dev`          | Start the development server                    |
| `npm run token`        | Authorize with Spotify and save a refresh token |
| `npm run token:deploy` | Update and deploy the production refresh token  |
| `npm run build`        | Build for production                            |
| `npm run preview`      | Preview the production build                    |
| `npm run format`       | Format files with Prettier                      |
| `npm run verify`       | Run tests, Svelte checks, and formatting checks |

Use of the Spotify API is subject to Spotify's [Developer Terms](https://developer.spotify.com/terms) and [Developer Policy](https://developer.spotify.com/policy).

## License

[MIT](LICENSE)
