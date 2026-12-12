import type { MoviePreview } from '@/features/movies/model';
import { movieFixtures } from '@/features/movies/data/fixtures';
import {
  expandedMovieFixtures,
  expandedArtworkCredits,
} from '../library-design/expanded-movie-fixtures';

// Existing licensed development assets only. No catalog calls or provider snapshots.
export const studyMovies: readonly MoviePreview[] = [
  ...movieFixtures,
  ...expandedMovieFixtures.map((movie, i) => ({
    id: movie.movieId,
    title: movie.title,
    year: movie.year,
    genres: [movie.genre],
    synopsis: '',
    runtimeSeconds: null,
    poster: { src: movie.poster, width: 600, height: 900 },
    backdrop: { src: movie.backdrop, width: 1600, height: 900 },
    exploreUrl: expandedArtworkCredits[i].url,
  })),
];
export const studyGenres = [
  { id: '28', name: 'Action' },
  { id: '12', name: 'Adventure' },
  { id: '35', name: 'Comedy' },
  { id: '18', name: 'Drama' },
  { id: '14', name: 'Fantasy' },
  { id: '27', name: 'Horror' },
  { id: '878', name: 'Science fiction' },
];
