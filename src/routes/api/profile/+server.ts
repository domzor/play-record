import { json, redirect } from "@sveltejs/kit";

/** @type {import('./$types').RequestHandler} */
export async function GET({ locals }) {
  const session = await locals.auth();

  if (!session?.accessToken) {
    throw redirect(303, "/login");
  }

  const response = await fetch("https://api.spotify.com/v1/me", {
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
    },
  });

  const data = await response.json();
  return json(data);
}
