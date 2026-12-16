/** Normalized presentation model; adapters validate identities and provider responses. */
export interface MovieImage {
  src: string;
  width: number;
  height: number;
  position?: string;
}

export interface MoviePreview {
  id: string;
  title: string;
  year: number | null;
  genres: readonly string[];
  synopsis: string;
  runtimeSeconds: number | null;
  backdrop: MovieImage;
  poster: MovieImage;
  /** Validated internal FRAME movie-detail destination, when available. */
  detailPath?: string;
  /** Validated catalog identity for optional private collection controls. */
  tmdbMovieId?: number;
  /** Existing external/provider destination. */
  exploreUrl: string;
  destinationLabel?: 'TMDB' | 'Blender Studio';
  recognition?: { label: string; sourceUrl: string };
}
