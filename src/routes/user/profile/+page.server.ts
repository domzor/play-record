import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ fetch }) => {
  const fetchProfile = await fetch("/api/profile");
  const profile = await fetchProfile.json();
  const fetchTopArtists = await fetch("/api/top-artists");
  const topArtists = await fetchTopArtists.json();
  const fetchTopTracks = await fetch("/api/top-tracks");
  const topTracks = await fetchTopTracks.json();
  return {
    profile: profile,
    topArtists: topArtists,
    topTracks: topTracks,
  };
};
