import { defineEnvVars } from "@sveltejs/kit/env";

const required = (name: string) => (value: string | undefined) => {
  if (!value) {
    throw new Error(`${name} is not set. See .env.example.`);
  }
  return value;
};

export const variables = defineEnvVars({
  SPOTIFY_CLIENT_ID: { schema: required("SPOTIFY_CLIENT_ID") },
  SPOTIFY_CLIENT_SECRET: { schema: required("SPOTIFY_CLIENT_SECRET") },
  SPOTIFY_REFRESH_TOKEN: { schema: required("SPOTIFY_REFRESH_TOKEN") },
});
