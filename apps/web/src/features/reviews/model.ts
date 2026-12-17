import type { journalClient } from '../ratings/client';
import type { MovieImage } from '../movies/model';
export type ReviewRecord = NonNullable<
  Awaited<ReturnType<typeof journalClient.movie>>['review']
>;
export type ReviewFilm = {
  movieId: number;
  title: string;
  artwork?: MovieImage;
};
export const reviewLength = (draft: string) => Array.from(draft.trim()).length;
