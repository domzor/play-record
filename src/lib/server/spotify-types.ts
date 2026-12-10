export type TimeRange = "short_term" | "medium_term" | "long_term";

export interface Image {
  url: string;
  width: number | null;
  height: number | null;
}

interface ExternalUrls {
  spotify?: string;
}

export interface Profile {
  id: string;
  display_name: string | null;
  images: Image[];
  external_urls: ExternalUrls;
}

export interface Artist {
  id: string;
  name: string;
  images: Image[];
  external_urls: ExternalUrls;
}

export interface Track {
  id: string;
  name: string;
  artists: Pick<Artist, "id" | "name" | "external_urls">[];
  album: {
    id: string;
    name: string;
    images: Image[];
    external_urls: ExternalUrls;
  };
  external_urls: ExternalUrls;
}

export interface PlayHistory {
  track: Track;
  played_at: string;
}

export interface Page<T> {
  items: T[];
}
