import { HttpException, Inject, Injectable } from '@nestjs/common';
import {
  movieSummarySchema,
  type LibraryCollectionQuery,
  type MovieSummary,
} from '@frame/contracts';
import { CatalogService } from '../catalog/catalog.service';
import {
  CatalogUnavailableException,
  MovieNotFoundException,
} from '../common/catalog-unavailable.exception';
import { LibraryService } from './library.service';
import { CATALOG_DEADLINE_MS } from '../catalog/catalog.policy';

type Metadata = {
  movie: MovieSummary | null;
  catalogStatus: 'live' | 'removed' | 'unavailable';
};
const unavailable = (): Metadata => ({
  movie: null,
  catalogStatus: 'unavailable',
});
const MAX_CANDIDATES = 100;
const CONCURRENCY = 4;

@Injectable()
export class LibraryCollectionService {
  constructor(
    @Inject(LibraryService) private readonly library: LibraryService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  private async enrich(ids: number[]): Promise<Metadata[]> {
    const results = ids.map(unavailable);
    const controller = new AbortController();
    let next = 0;
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, ids.length) },
      async () => {
        while (!controller.signal.aborted) {
          const index = next++;
          if (index >= ids.length) return;
          try {
            const detail = await this.catalog.detail(
              ids[index],
              controller.signal,
            );
            const fields = Object.keys(movieSummarySchema.shape).map((key) => [
              key,
              detail[key as keyof typeof detail],
            ]);
            results[index] = {
              movie: movieSummarySchema.parse(Object.fromEntries(fields)),
              catalogStatus: 'live',
            };
          } catch (error) {
            if (error instanceof MovieNotFoundException)
              results[index] = { movie: null, catalogStatus: 'removed' };
            else if (error instanceof HttpException)
              results[index] = unavailable();
            else throw error;
          }
        }
      },
    );
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        Promise.all(workers),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve();
          }, CATALOG_DEADLINE_MS);
        }),
      ]);
      return results.map((item) => ({ ...item }));
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  async collection(userId: string, query: LibraryCollectionQuery) {
    const page = Number(query.page);
    const global =
      !!query.q ||
      !!query.genreId ||
      query.sort === 'title' ||
      query.sort === 'release';
    if (!global) {
      const result = await this.library.collection(
        userId,
        query.collection,
        page,
        query.sort === 'viewed' ? 'viewed' : 'updated',
      );
      const metadata = await this.enrich(
        result.entries.map((entry) => entry.tmdbMovieId),
      );
      return {
        ...result,
        entries: result.entries.map((entry, index) => ({
          entry,
          ...metadata[index],
        })),
      };
    }
    const candidates = await this.library.candidates(userId, query.collection);
    if (candidates.length > MAX_CANDIDATES)
      throw new CatalogUnavailableException(503, 'candidate_limit');
    const metadata = await this.enrich(
      candidates.map((entry) => entry.tmdbMovieId),
    );
    if (metadata.some((item) => item.catalogStatus === 'unavailable'))
      throw new CatalogUnavailableException(503, 'metadata_unavailable');
    const needle = query.q?.toLowerCase();
    const entries = candidates
      .map((entry, index) => ({ entry, ...metadata[index] }))
      .filter(
        ({ movie }) =>
          (!needle || !!movie?.title.toLowerCase().includes(needle)) &&
          (!query.genreId || !!movie?.genreIds.includes(Number(query.genreId))),
      );
    const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    entries.sort((a, b) => {
      let order = 0;
      if (query.sort === 'title' || query.sort === 'release') {
        const left =
          query.sort === 'title'
            ? a.movie?.title.toLowerCase()
            : a.movie?.releaseDate;
        const right =
          query.sort === 'title'
            ? b.movie?.title.toLowerCase()
            : b.movie?.releaseDate;
        order =
          left && right
            ? compare(left, right) * (query.sort === 'release' ? -1 : 1)
            : left
              ? -1
              : right
                ? 1
                : 0;
      } else if (query.sort === 'viewed') {
        const left = a.entry.viewedOn?.toISOString();
        const right = b.entry.viewedOn?.toISOString();
        order =
          left && right ? compare(right, left) : left ? -1 : right ? 1 : 0;
      } else order = b.entry.updatedAt.getTime() - a.entry.updatedAt.getTime();
      return order || compare(b.entry.id, a.entry.id);
    });
    return {
      page,
      pageSize: 20,
      total: entries.length,
      entries: entries.slice((page - 1) * 20, page * 20),
    };
  }
}
