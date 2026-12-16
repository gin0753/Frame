import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Put,
  Query,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  emptyQuerySchema,
  journalDeleteResponseSchema,
  journalHistoryQuerySchema,
  journalResponseSchema,
  movieParamsSchema,
  ratingHistoryResponseSchema,
  ratingInputSchema,
  ratingRecordSchema,
  reviewHistoryQuerySchema,
  reviewHistoryResponseSchema,
  reviewInputSchema,
  reviewRecordSchema,
  type JournalHistoryQuery,
  type MovieParams,
  type RatingInput,
  type ReviewHistoryQuery,
  type ReviewInput,
} from '@frame/contracts';
import { AUTH_THROTTLE, MutationGuard } from '../auth/mutation.guard';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import {
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} from '../library/library.controller';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { JournalService } from './journal.service';
import { JournalProductionGuard } from './journal-production.guard';

@Controller('me')
@UseGuards(
  SessionGuard,
  LibraryIdentityGuard,
  JournalProductionGuard,
  LibraryIsolationGuard,
)
export class JournalController {
  constructor(
    @Inject(JournalService) private readonly journal: JournalService,
  ) {}
  @Get('journal/:tmdbMovieId')
  @Header('Cache-Control', 'private, no-store')
  async read(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema)) params: MovieParams,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
  ) {
    void query;
    return journalResponseSchema.parse(
      await this.journal.read(req.frameUser!.id, Number(params.tmdbMovieId)),
    );
  }
  @Get('ratings')
  @Header('Cache-Control', 'private, no-store')
  async ratings(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(journalHistoryQuerySchema))
    query: JournalHistoryQuery,
  ) {
    return ratingHistoryResponseSchema.parse(
      await this.journal.ratings(req.frameUser!.id, query),
    );
  }
  @Get('reviews')
  @Header('Cache-Control', 'private, no-store')
  async reviews(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(reviewHistoryQuerySchema))
    query: ReviewHistoryQuery,
  ) {
    return reviewHistoryResponseSchema.parse(
      await this.journal.reviews(req.frameUser!.id, query),
    );
  }
  @Put('ratings/:tmdbMovieId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async putRating(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema)) params: MovieParams,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
    @Body(new ZodValidationPipe(ratingInputSchema)) input: RatingInput,
  ) {
    void query;
    return ratingRecordSchema.parse(
      await this.journal.putRating(
        req.frameUser!.id,
        Number(params.tmdbMovieId),
        input.score,
      ),
    );
  }
  @Put('reviews/:tmdbMovieId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async putReview(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema)) params: MovieParams,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
    @Body(new ZodValidationPipe(reviewInputSchema)) input: ReviewInput,
  ) {
    void query;
    return reviewRecordSchema.parse(
      await this.journal.putReview(
        req.frameUser!.id,
        Number(params.tmdbMovieId),
        input.body,
      ),
    );
  }
  @Delete('ratings/:tmdbMovieId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async deleteRating(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema)) params: MovieParams,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
  ) {
    void query;
    return journalDeleteResponseSchema.parse(
      await this.journal.delete(
        req.frameUser!.id,
        Number(params.tmdbMovieId),
        'rating',
      ),
    );
  }
  @Delete('reviews/:tmdbMovieId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async deleteReview(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema)) params: MovieParams,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
  ) {
    void query;
    return journalDeleteResponseSchema.parse(
      await this.journal.delete(
        req.frameUser!.id,
        Number(params.tmdbMovieId),
        'review',
      ),
    );
  }
}
