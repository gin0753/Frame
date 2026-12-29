import {
  HttpException,
  BadRequestException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  genresResponseSchema,
  moviePageSchema,
  movieDetailSchema,
  searchQuerySchema,
  discoverQuerySchema,
  type DiscoverQuery,
} from '@frame/contracts';
import { ZodError } from 'zod';
import { TmdbAdapter } from './tmdb/tmdb.adapter';
import { TmdbError } from './tmdb/tmdb.error';
import type { TmdbImageConfig } from './tmdb/tmdb.schemas';
import { tmdbImageConfigSchema } from './tmdb/tmdb.schemas';
import {
  CatalogCoordinator,
  CatalogCoordinationError,
} from './catalog.coordinator';
import { CATALOG_DEADLINE_MS, catalogKey } from './catalog.policy';
export { CATALOG_DEADLINE_MS } from './catalog.policy';
import {
  CatalogUnavailableException,
  MovieNotFoundException,
} from '../common/catalog-unavailable.exception';
import {
  normalizeGenre,
  normalizeMovieDetail,
  normalizeMoviePage,
} from './catalog.normalizer';

// Outer web consumer and local proxy remain at 3000 ms. Reserve 800 ms for
// routing, normalization and response delivery; the adapter's standalone 3000 ms
// child guard is capped by this shared signal, never added to this budget.

@Injectable()
export class CatalogService {
  #metrics = { requests: 0, totalDurationMs: 0, failed: 0 };
  constructor(
    @Inject(TmdbAdapter) private readonly tmdb: TmdbAdapter,
    @Inject(CatalogCoordinator)
    private readonly coordinator: CatalogCoordinator,
  ) {}
  diagnostics() {
    return {
      ...this.#metrics,
      coordinator: this.coordinator.diagnostics(),
      provider: this.tmdb.diagnostics(),
    };
  }
  private async read<T>(
    work: (signal: AbortSignal) => Promise<T>,
    callerSignal?: AbortSignal,
  ): Promise<T> {
    const started = performance.now();
    this.#metrics.requests++;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort(
        new DOMException('Catalog deadline exceeded', 'TimeoutError'),
      );
    }, CATALOG_DEADLINE_MS);
    const signal = AbortSignal.any([
      controller.signal,
      ...(callerSignal ? [callerSignal] : []),
    ]);
    try {
      signal.throwIfAborted();
      const result = await work(signal);
      signal.throwIfAborted();
      return result;
    } catch (error) {
      this.#metrics.failed++;
      if (timedOut || callerSignal?.aborted)
        throw new CatalogUnavailableException(
          503,
          timedOut ? 'deadline' : 'cancelled',
        );
      if (error instanceof ZodError)
        throw new CatalogUnavailableException(502, 'invalid_response');
      if (error instanceof CatalogCoordinationError) {
        const reasons = {
          CAPACITY: 'coordination_capacity',
          TIMEOUT: 'coordination_timeout',
          CANCELLED: 'coordination_cancelled',
          SHUTDOWN: 'coordination_shutdown',
        } as const;
        throw new CatalogUnavailableException(503, reasons[error.category]);
      }
      if (!(error instanceof TmdbError)) throw error;
      const status =
        error.category === 'INVALID_REQUEST'
          ? 400
          : error.category === 'RATE_LIMITED'
            ? 429
            : [
                  'CONFIGURATION',
                  'AUTHENTICATION',
                  'TIMEOUT',
                  'CANCELLED',
                  'CAPACITY',
                ].includes(error.category)
              ? 503
              : 502;
      if (status === 502 || status === 503) {
        const reasons = {
          CONFIGURATION: 'provider_configuration',
          CAPACITY: 'coordination_capacity',
          AUTHENTICATION: 'provider_authentication',
          TIMEOUT: 'provider_timeout',
          CANCELLED: 'provider_cancelled',
          NETWORK: 'provider_network',
          UPSTREAM: 'provider_upstream',
          NOT_FOUND: 'provider_not_found',
          UNEXPECTED_RESPONSE: 'provider_unexpected_response',
        } as const;
        const category = error.category as keyof typeof reasons;
        throw new CatalogUnavailableException(status, reasons[category]);
      }
      throw new HttpException('Catalog unavailable', status);
    } finally {
      clearTimeout(timer);
      cancel();
      this.#metrics.totalDurationMs += performance.now() - started;
    }
  }
  private movieRead<T, R>(
    loadMovie: (signal: AbortSignal) => Promise<T>,
    normalize: (movie: T, config: TmdbImageConfig) => R,
    sharedSignal: AbortSignal,
  ) {
    const controller = new AbortController();
    const cancel = () =>
      controller.abort(sharedSignal.aborted ? sharedSignal.reason : undefined);
    const signal = AbortSignal.any([sharedSignal, controller.signal]);
    return (async () => {
      // Both operations are independent. Schedule both before awaiting either;
      // retain their promises so failed/aborted siblings are cancelled and drained.
      const requests = [
        Promise.resolve().then(() => loadMovie(signal)),
        Promise.resolve().then(() =>
          this.coordinator.get(
            catalogKey('configuration'),
            'configuration',
            tmdbImageConfigSchema,
            (signal) => this.tmdb.imageConfiguration({ signal }),
            signal,
          ),
        ),
      ] as const;
      try {
        const [movie, config] = await Promise.all(requests);
        signal.throwIfAborted();
        return normalize(movie, config);
      } finally {
        cancel();
        await Promise.allSettled(requests);
      }
    })();
  }
  trending(
    timeWindow: 'day' | 'week',
    signal?: AbortSignal,
    suitableOnly = false,
  ) {
    return this.read(
      (caller) =>
        this.coordinator.get(
          catalogKey('trending', [
            timeWindow,
            1,
            ...(suitableOnly ? ['suitable-only'] : []),
          ]),
          'trending',
          moviePageSchema,
          (shared) =>
            this.movieRead(
              (signal) => this.tmdb.trending(timeWindow, { signal }),
              (movie, config) =>
                normalizeMoviePage(movie, config, 1, true, false, suitableOnly),
              shared,
            ),
          caller,
        ),
      signal,
    );
  }
  popular(page: number, signal?: AbortSignal, suitableOnly = false) {
    return this.read(
      (caller) =>
        this.coordinator.get(
          catalogKey('popular', [
            page,
            ...(suitableOnly ? ['suitable-only'] : []),
          ]),
          'popular',
          moviePageSchema,
          (shared) =>
            this.movieRead(
              (signal) => this.tmdb.popular({ page, signal }),
              (movie, config) =>
                normalizeMoviePage(
                  movie,
                  config,
                  page,
                  false,
                  false,
                  suitableOnly,
                ),
              shared,
            ),
          caller,
        ),
      signal,
    );
  }
  search(query: string, signal?: AbortSignal, page = 1) {
    const { q } = searchQuerySchema.parse({ q: query, page: String(page) });
    return this.read(
      (caller) =>
        this.coordinator.get(
          catalogKey('search', [q, page, 'adult:false']),
          'search',
          moviePageSchema,
          (shared) =>
            this.movieRead(
              (signal) => this.tmdb.search(q, { signal, page }),
              // Search follows the frozen accessible-range totals policy.
              (movie, config) =>
                normalizeMoviePage(movie, config, page, false, true),
              shared,
            ),
          caller,
        ),
      signal,
    );
  }
  discover(input: DiscoverQuery, signal?: AbortSignal, suitableOnly = false) {
    const query = discoverQuerySchema.parse(input);
    const { genreId, yearFrom, yearTo, sort } = query;
    const page = Number(query.page);
    return this.read(
      (caller) =>
        this.coordinator.get(
          catalogKey('discover', [
            genreId || '',
            yearFrom || '',
            yearTo || '',
            sort,
            page,
            'adult:false',
            'video:false',
            sort === 'rated' ? 'votes:100' : 'votes:unset',
            ...(suitableOnly ? ['suitable-only'] : []),
          ]),
          'discover',
          moviePageSchema,
          (shared) =>
            this.movieRead(
              async (signal) => {
                if (genreId) {
                  const dictionary = await this.readGenres(signal);
                  if (
                    !dictionary.items.some(
                      (genre) => genre.id === Number(genreId),
                    )
                  )
                    throw new BadRequestException('Choose an available genre.');
                }
                return this.tmdb.discover(query, { signal });
              },
              (movie, config) =>
                normalizeMoviePage(
                  movie,
                  config,
                  page,
                  false,
                  true,
                  suitableOnly,
                ),
              shared,
            ),
          caller,
        ),
      signal,
    );
  }
  private readGenres(signal: AbortSignal) {
    return this.coordinator.get(
      catalogKey('genres'),
      'genres',
      genresResponseSchema,
      async (signal) =>
        genresResponseSchema.parse({
          items: (await this.tmdb.genres({ signal })).genres.map(
            normalizeGenre,
          ),
        }),
      signal,
    );
  }
  genres(signal?: AbortSignal) {
    return this.read((caller) => this.readGenres(caller), signal);
  }
  similar(movieId: number, signal?: AbortSignal, page = 1) {
    return this.read(
      (caller) =>
        this.coordinator.get(
          catalogKey('similar', [movieId, page, 'suitable-only']),
          'similar',
          moviePageSchema,
          (shared) =>
            this.movieRead(
              (signal) => this.tmdb.similar(movieId, { signal, page }),
              (movie, config) =>
                normalizeMoviePage(movie, config, page, false, true, true),
              shared,
            ),
          caller,
        ),
      signal,
    );
  }
  detail(id: number, signal?: AbortSignal) {
    return this.read(
      (caller) =>
        this.coordinator.get(
          catalogKey('detail', [id, 'credits,videos']),
          'detail',
          movieDetailSchema,
          (shared) =>
            this.movieRead(
              async (signal) => {
                try {
                  return await this.tmdb.details(id, { signal });
                } catch (error) {
                  // Only a movie-operation 404 establishes that the movie is absent.
                  if (
                    error instanceof TmdbError &&
                    error.category === 'NOT_FOUND'
                  )
                    throw new MovieNotFoundException();
                  throw error;
                }
              },
              normalizeMovieDetail,
              shared,
            ),
          caller,
        ),
      signal,
    );
  }
}
