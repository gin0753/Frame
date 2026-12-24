import {
  Controller,
  Get,
  Header,
  Inject,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  recommendationQuerySchema,
  recommendationResponseSchema,
  type RecommendationQuery,
} from '@frame/contracts';
import type { Response } from 'express';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import {
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} from '../library/library.controller';
import { JournalProductionGuard } from '../journal/journal-production.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CatalogUnavailableException } from '../common/catalog-unavailable.exception';
import { withProviderBudget } from '../catalog/provider-budget';
import { CandidateGenerationService } from './candidate-generation.service';
import { rankRecommendations } from './recommendation-ranking';

@Controller('me/recommendations')
@UseGuards(
  SessionGuard,
  LibraryIdentityGuard,
  JournalProductionGuard,
  LibraryIsolationGuard,
)
export class RecommendationsController {
  constructor(
    @Inject(CandidateGenerationService)
    private readonly candidates: CandidateGenerationService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @Req() request: AuthenticatedRequest,
    @Query(new ZodValidationPipe(recommendationQuerySchema))
    query: RecommendationQuery,
    @Res({ passthrough: true }) response: Response,
  ) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(
      () =>
        controller.abort(
          new DOMException('Recommendation deadline exceeded', 'TimeoutError'),
        ),
      2700,
    );
    request.once('aborted', cancel);
    response.once('close', cancel);
    const cancelled = new Promise<never>((_resolve, reject) =>
      controller.signal.addEventListener(
        'abort',
        () =>
          reject(
            new CatalogUnavailableException(
              503,
              controller.signal.reason?.name === 'TimeoutError'
                ? 'deadline'
                : 'cancelled',
            ),
          ),
        { once: true },
      ),
    );
    try {
      return await withProviderBudget(() =>
        Promise.race([
          this.candidates
            .generate(
              request.frameUser!.id,
              controller.signal,
              Number(query.sourcePage),
            )
            .then((result) =>
              recommendationResponseSchema.parse(
                rankRecommendations(
                  result,
                  Number(query.limit),
                  new Set(
                    query.excludeIds
                      ? query.excludeIds.split(',').map(Number)
                      : [],
                  ),
                ),
              ),
            ),
          cancelled,
        ]),
      );
    } finally {
      clearTimeout(timer);
      request.removeListener('aborted', cancel);
      response.removeListener('close', cancel);
      controller.abort();
    }
  }
}
