import {
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CatalogService } from '../catalog/catalog.service';
import { MovieNotFoundException } from '../common/catalog-unavailable.exception';
import {
  calculateGenreAffinity,
  effectiveSignals,
  sampleSignals,
  SIGNAL_SAMPLE_LIMIT,
  type SignalMovie,
} from './genre-affinity';

@Injectable()
export class PreferenceSignalsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
  ) {}

  // Internal only: identity must come from the guarded caller, never request data.
  async read(
    userId: string,
    available: {
      movies?: ReadonlyMap<number, SignalMovie>;
      genreIds?: ReadonlySet<number>;
      signal?: AbortSignal;
    } = {},
  ) {
    const client = this.db.client;
    if (!client) throw new ServiceUnavailableException();
    const snapshot = await client.$transaction(
      async (tx) => {
        const user = await tx.user.findFirst({
          where: { id: userId, deletedAt: null },
          select: { preferredGenreIds: true },
        });
        if (!user) throw new UnauthorizedException();
        const ratingSelect = {
          tmdbMovieId: true,
          score: true,
          updatedAt: true,
        } as const;
        const positive = await tx.rating.findMany({
          where: { userId, score: { gte: 6 } },
          select: ratingSelect,
          orderBy: [
            { score: 'desc' },
            { updatedAt: 'desc' },
            { tmdbMovieId: 'asc' },
          ],
          take: SIGNAL_SAMPLE_LIMIT,
        });
        const negative = await tx.rating.findMany({
          where: { userId, score: { lte: 4 } },
          select: ratingSelect,
          orderBy: [
            { score: 'asc' },
            { updatedAt: 'desc' },
            { tmdbMovieId: 'asc' },
          ],
          take: SIGNAL_SAMPLE_LIMIT,
        });
        const entries = [];
        for (const flag of [
          'isFavorite',
          'inWatchlist',
          'isWatched',
        ] as const) {
          entries.push(
            ...(await tx.libraryEntry.findMany({
              where: {
                userId,
                [flag]: true,
                ...(flag !== 'isFavorite' ? { isFavorite: false } : {}),
                ...(flag === 'isWatched' ? { inWatchlist: false } : {}),
              },
              select: {
                tmdbMovieId: true,
                isFavorite: true,
                inWatchlist: true,
                isWatched: true,
                updatedAt: true,
              },
              orderBy: [{ updatedAt: 'desc' }, { tmdbMovieId: 'asc' }],
              take: SIGNAL_SAMPLE_LIMIT,
            })),
          );
        }
        // Includes neutral/low-priority ratings absent from the strength shortlists.
        // Without this bounded lookup a Favorite could override an existing rating.
        const ids = [...new Set(entries.map((entry) => entry.tmdbMovieId))];
        const overrides = ids.length
          ? await tx.rating.findMany({
              where: { userId, tmdbMovieId: { in: ids } },
              select: ratingSelect,
            })
          : [];
        return {
          preferredGenreIds: user.preferredGenreIds,
          signals: sampleSignals(
            effectiveSignals([...positive, ...negative, ...overrides], entries),
          ),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );

    const movies = new Map<number, SignalMovie>();
    for (const item of snapshot.signals) {
      const movie = available.movies?.get(item.tmdbMovieId);
      if (movie?.id === item.tmdbMovieId) movies.set(item.tmdbMovieId, movie);
    }
    let genreIds: ReadonlySet<number> | null = available.genreIds ?? null;
    let partial = false,
      metadataAttempts = 0;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      ...(available.signal ? [available.signal] : []),
    ]);
    const timer = setTimeout(() => controller.abort(), 1500);
    const aborted = new Promise<void>((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', () => resolve(), { once: true });
    });
    const work = async () => {
      if (!snapshot.preferredGenreIds.length && !snapshot.signals.length)
        return;
      if (!genreIds && !signal.aborted) {
        try {
          const genres = await this.catalog.genres(signal);
          if (!signal.aborted)
            genreIds = new Set(genres.items.map((genre) => genre.id));
        } catch (error) {
          if (!(error instanceof HttpException)) throw error;
          partial = true;
        }
      }
      let next = 0;
      const missing = snapshot.signals.filter(
        (item) => !movies.has(item.tmdbMovieId),
      );
      // Three detail reads * at most two provider dependencies = six physical
      // calls. The dictionary read completes first; no new scheduling framework.
      await Promise.all(
        Array.from({ length: Math.min(3, missing.length) }, async () => {
          while (!signal.aborted) {
            const item = missing[next++];
            if (!item) return;
            metadataAttempts++;
            try {
              const movie = await this.catalog.detail(item.tmdbMovieId, signal);
              if (!signal.aborted) {
                if (movie.id === item.tmdbMovieId)
                  movies.set(item.tmdbMovieId, movie);
                else partial = true;
              }
            } catch (error) {
              if (!(error instanceof HttpException)) throw error;
              if (!(error instanceof MovieNotFoundException)) partial = true;
            }
          }
        }),
      );
    };
    try {
      await Promise.race([work(), aborted]);
    } finally {
      partial ||= signal.aborted;
      clearTimeout(timer);
      controller.abort();
    }
    return {
      profile: calculateGenreAffinity(
        snapshot.preferredGenreIds,
        snapshot.signals,
        movies,
        genreIds,
      ),
      signals: snapshot.signals,
      movies: new Map([...movies].sort(([a], [b]) => a - b)),
      partial,
      metadataAttempts,
    };
  }
}
