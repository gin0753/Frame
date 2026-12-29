import {
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { MovieSummary } from '@frame/contracts';
import { CatalogService } from '../catalog/catalog.service';
import { DatabaseService } from '../database/database.service';
import { CatalogUnavailableException } from '../common/catalog-unavailable.exception';
import { PreferenceSignalsService } from './preference-signals.service';
import {
  candidateSources,
  mergeCandidates,
  selectSeeds,
  type CandidateSource,
} from './candidate-sources';

@Injectable()
export class CandidateGenerationService {
  constructor(
    @Inject(PreferenceSignalsService)
    private readonly preferences: PreferenceSignalsService,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(DatabaseService) private readonly db: DatabaseService,
  ) {}

  // Internal only; the future endpoint must supply its guarded session user ID.
  async generate(userId: string, callerSignal?: AbortSignal, sourcePage = 1) {
    if (!Number.isInteger(sourcePage) || sourcePage < 1 || sourcePage > 3)
      throw new RangeError('Source page must be from 1 to 3');
    const started = performance.now();
    const controller = new AbortController();
    // Reserve 200ms of the 2.7s evaluation deadline for complete eligibility.
    const timer = setTimeout(() => controller.abort(), 2500);
    const signal = AbortSignal.any([
      controller.signal,
      ...(callerSignal ? [callerSignal] : []),
    ]);
    const aborted = new Promise<void>((resolve) => {
      if (signal.aborted) resolve();
      else signal.addEventListener('abort', () => resolve(), { once: true });
    });
    try {
      const preferences = await this.preferences.read(userId, { signal });
      if (callerSignal?.aborted)
        throw new CatalogUnavailableException(503, 'cancelled');
      const seeds = selectSeeds(preferences);
      const plan = candidateSources(preferences, seeds);
      const pages: (
        | { source: CandidateSource; items: MovieSummary[]; sourcePage: number }
        | undefined
      )[] = Array(plan.length);
      // Fetch broad fallback early; summary precedence still follows plan order.
      const order = plan
        .map((source, index) => ({ source, index }))
        .sort(
          (a, b) =>
            Number(
              b.source.kind === 'trending' || b.source.kind === 'popular',
            ) -
              Number(
                a.source.kind === 'trending' || a.source.kind === 'popular',
              ) || a.index - b.index,
        );
      let hasNextSourcePage = false;
      let next = 0,
        operations = 0,
        succeeded = 0;
      let partial = preferences.partial;
      const load = (source: CandidateSource) => {
        switch (source.kind) {
          case 'discover':
            return this.catalog.discover(
              {
                genreId: String(source.genreId),
                page: String(sourcePage),
                sort: 'popular',
              },
              signal,
              true,
            );
          case 'similar':
            return this.catalog.similar(source.seedMovieId, signal, sourcePage);
          case 'trending':
            return this.catalog.trending('day', signal, true);
          case 'popular':
            return this.catalog.popular(sourcePage, signal, true);
        }
      };
      const workers = Array.from(
        { length: Math.min(3, plan.length) },
        async () => {
          while (!signal.aborted) {
            const job = order[next++];
            if (!job) return;
            operations++;
            try {
              const page = await load(job.source);
              if (!signal.aborted) {
                pages[job.index] = {
                  source: job.source,
                  items: page.items,
                  sourcePage: job.source.kind === 'trending' ? 1 : sourcePage,
                };
                if (
                  job.source.kind !== 'trending' &&
                  page.totalPages > sourcePage &&
                  sourcePage < 3
                )
                  hasNextSourcePage = true;
                succeeded++;
              }
            } catch (error) {
              if (!(error instanceof HttpException)) throw error;
              partial = true;
            }
          }
        },
      );
      try {
        await Promise.race([Promise.all(workers), aborted]);
      } finally {
        partial ||= signal.aborted;
        controller.abort();
        clearTimeout(timer);
      }
      if (callerSignal?.aborted)
        throw new CatalogUnavailableException(503, 'cancelled');
      if (!succeeded)
        throw new CatalogUnavailableException(503, 'metadata_unavailable');
      const candidates = mergeCandidates(
        pages.filter((page) => page !== undefined),
      );
      const ids = candidates.map((candidate) => candidate.movie.id);
      const client = this.db.client;
      if (!client) throw new ServiceUnavailableException();
      // Complete checks cover the merged pool, not the representative sample.
      const excluded = await client
        .$transaction(
          async (tx) => {
            const active = await tx.user.findFirst({
              where: { id: userId, deletedAt: null },
              select: { id: true },
            });
            if (!active) throw new UnauthorizedException();
            const excluded = new Set<number>();
            for (let offset = 0; offset < ids.length; offset += 100) {
              const batch = ids.slice(offset, offset + 100);
              const memberships = await tx.libraryEntry.findMany({
                where: {
                  userId,
                  tmdbMovieId: { in: batch },
                  OR: [
                    { isWatched: true },
                    { inWatchlist: true },
                    { isFavorite: true },
                  ],
                },
                select: { tmdbMovieId: true },
              });
              const ratings = await tx.rating.findMany({
                where: { userId, tmdbMovieId: { in: batch } },
                select: { tmdbMovieId: true },
              });
              for (const row of [...memberships, ...ratings])
                excluded.add(row.tmdbMovieId);
            }
            return excluded;
          },
          { isolationLevel: 'RepeatableRead' },
        )
        .catch((error: unknown) => {
          if (error instanceof UnauthorizedException) throw error;
          throw new ServiceUnavailableException();
        });
      if (callerSignal?.aborted || performance.now() - started >= 2700)
        throw new CatalogUnavailableException(
          503,
          callerSignal?.aborted ? 'cancelled' : 'deadline',
        );
      // No retries: signals <=8*2+1; lists <=4*3+5*2; total <=39 HTTP attempts.
      return {
        items: candidates.filter(
          (candidate) => !excluded.has(candidate.movie.id),
        ),
        profile: preferences.profile,
        seeds,
        partial,
        sourceOperations: operations,
        sourcePage,
        hasNextSourcePage,
      };
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }
}
