# Play Record

A personal hobby project that shows my Spotify profile, top artists and tracks, and recently played tracks. Built with SvelteKit and hosted on Vercel; it is not affiliated with or endorsed by Spotify.

It's still a WIP and has not been styled yet.

Live site: [play-record.vercel.app](https://play-record.vercel.app/)

There's no login or database. The server uses a refresh token to read one Spotify account and doesn't persist fetched data, though responses may be cached by Vercel's CDN for five minutes.

## Running it

This project is configured for one Spotify account. To run your own instance, create a Spotify app and authorize your account.

### Prerequisites

- Node.js 22.17 or newer
- A Spotify app from the [developer dashboard](https://developer.spotify.com/dashboard) with the redirect URI `http://127.0.0.1:5173/callback`

### Setup

```sh
npm install
cp .env.example .env
```

Add your Spotify app's client ID and client secret to `.env`, then authorize your account and get a refresh token:

```sh
npm run token
```

The script saves the token to `.env` and copies it to the clipboard when available. Treat it as a secret. The script can also update the `SPOTIFY_AUTHORIZED_AT` GitHub repository variable for the optional reminder workflow; this requires the GitHub CLI (`gh`) to be installed and authenticated.

Start the development server:

```sh
npm run dev
```

### Deploying to Vercel

Import the repository to Vercel as a SvelteKit project and set `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, and `SPOTIFY_REFRESH_TOKEN` as environment variables. `SPOTIFY_REDIRECT_URI` is only used by the local token script.

### Re-authorizing

If the refresh token expires or is revoked, the page reports that Spotify access needs to be re-authorized. Run `npm run token`, update `SPOTIFY_REFRESH_TOKEN` in Vercel, and redeploy. The optional monthly [GitHub Action](.github/workflows/token-reminder.yml) opens an issue when the date in `SPOTIFY_AUTHORIZED_AT` is about five months old.

## Scripts

| Command           | Description                                     |
| ----------------- | ----------------------------------------------- |
| `npm run dev`     | Start the development server                    |
| `npm run token`   | Authorize with Spotify and save a refresh token |
| `npm run build`   | Build for production                            |
| `npm run preview` | Preview the production build                    |
| `npm run format`  | Format files with Prettier                      |
| `npm run verify`  | Run tests, Svelte checks, and formatting checks |

Use of the Spotify API is subject to Spotify's [Developer Terms](https://developer.spotify.com/terms) and [Developer Policy](https://developer.spotify.com/policy).

## License

[MIT](LICENSE)
