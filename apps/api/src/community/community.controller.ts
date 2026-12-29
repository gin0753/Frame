import {
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  communityIdentityInputSchema,
  communityIdentitySchema,
  communityListQuerySchema,
  communityListSchema,
  communityReviewInputSchema,
  communityReviewParamsSchema,
  communityReviewSchema,
  communityDeleteSchema,
  communityLikeSchema,
  communityReplyParamsSchema,
  communityReplyInputSchema,
  communityReplyListQuerySchema,
  communityReplyListSchema,
  communityReplyMutationSchema,
  emptyQuerySchema,
  movieParamsSchema,
} from '@frame/contracts';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import { AUTH_THROTTLE, MutationGuard } from '../auth/mutation.guard';
import { LibraryIdentityGuard } from '../library/library.controller';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CommunityService } from './community.service';

@Injectable()
class CommunityProductionGuard implements CanActivate {
  canActivate() {
    if (process.env.NODE_ENV === 'production')
      throw new ServiceUnavailableException();
    return true;
  }
}
@Injectable()
class OptionalSessionGuard implements CanActivate {
  constructor(
    @Inject(SessionGuard) private readonly session: SessionGuard,
    @Inject(LibraryIdentityGuard)
    private readonly identity: LibraryIdentityGuard,
  ) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // Reads without an expected viewer are public even when a cookie exists.
    // Viewer permissions must never be cached under another account's scope.
    if (request.get('x-frame-expected-user-id') === undefined) return true;
    await this.session.canActivate(context);
    return this.identity.canActivate(context);
  }
}
@Controller()
@UseGuards(CommunityProductionGuard)
export class CommunityController {
  constructor(
    @Inject(CommunityService) private readonly community: CommunityService,
  ) {}
  @Get('me/community-identity')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard)
  async identity(
    @Req() req: AuthenticatedRequest,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
  ) {
    void query;
    return communityIdentitySchema.parse(
      await this.community.identity(req.frameUser!.id),
    );
  }
  @Put('me/community-identity')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'profile')
  async setIdentity(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(communityIdentityInputSchema))
    input: { communityDisplayName: string },
  ) {
    return communityIdentitySchema.parse(
      await this.community.setIdentity(
        req.frameUser!.id,
        input.communityDisplayName,
      ),
    );
  }
  @Get('movies/:tmdbMovieId/community/reviews')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(OptionalSessionGuard)
  async list(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema))
    params: { tmdbMovieId: string },
    @Query(new ZodValidationPipe(communityListQuerySchema))
    query: { sort: 'top' | 'latest'; offset: string; limit: string },
  ) {
    return communityListSchema.parse(
      await this.community.list(
        Number(params.tmdbMovieId),
        Number(query.offset),
        Number(query.limit),
        req.frameUser?.id,
        query.sort,
      ),
    );
  }
  @Post('movies/:tmdbMovieId/community/reviews')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async create(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema))
    params: { tmdbMovieId: string },
    @Body(new ZodValidationPipe(communityReviewInputSchema))
    input: { rating: number; body: string; spoiler: boolean },
  ) {
    return communityReviewSchema.parse(
      await this.community.create(
        req.frameUser!.id,
        Number(params.tmdbMovieId),
        input,
      ),
    );
  }
  @Patch('community/reviews/:reviewId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async edit(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReviewParamsSchema))
    params: { reviewId: string },
    @Body(new ZodValidationPipe(communityReviewInputSchema))
    input: { rating: number; body: string; spoiler: boolean },
  ) {
    return communityReviewSchema.parse(
      await this.community.change(req.frameUser!.id, params.reviewId, input),
    );
  }
  @Delete('community/reviews/:reviewId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReviewParamsSchema))
    params: { reviewId: string },
    @Body(new ZodValidationPipe(emptyQuerySchema)) body: Record<string, never>,
  ) {
    void body;
    return communityDeleteSchema.parse(
      await this.community.change(req.frameUser!.id, params.reviewId),
    );
  }

  @Put('community/reviews/:reviewId/like')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async like(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReviewParamsSchema))
    params: { reviewId: string },
    @Body(new ZodValidationPipe(emptyQuerySchema)) body: Record<string, never>,
  ) {
    void body;
    return communityLikeSchema.parse(
      await this.community.like(req.frameUser!.id, params.reviewId, true),
    );
  }

  @Delete('community/reviews/:reviewId/like')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async unlike(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReviewParamsSchema))
    params: { reviewId: string },
    @Body(new ZodValidationPipe(emptyQuerySchema)) body: Record<string, never>,
  ) {
    void body;
    return communityLikeSchema.parse(
      await this.community.like(req.frameUser!.id, params.reviewId, false),
    );
  }

  @Get('community/reviews/:reviewId/replies')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(OptionalSessionGuard)
  async replies(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReviewParamsSchema))
    params: { reviewId: string },
    @Query(new ZodValidationPipe(communityReplyListQuerySchema))
    query: { offset: string; limit: string },
  ) {
    return communityReplyListSchema.parse(
      await this.community.replies(
        params.reviewId,
        Number(query.offset),
        Number(query.limit),
        req.frameUser?.id,
      ),
    );
  }

  @Post('community/reviews/:reviewId/replies')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async createReply(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReviewParamsSchema))
    params: { reviewId: string },
    @Body(new ZodValidationPipe(communityReplyInputSchema))
    input: { body: string; spoiler: boolean },
  ) {
    return communityReplyMutationSchema.parse(
      await this.community.createReply(
        req.frameUser!.id,
        params.reviewId,
        input,
      ),
    );
  }

  @Patch('community/replies/:replyId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async editReply(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReplyParamsSchema))
    params: { replyId: string },
    @Body(new ZodValidationPipe(communityReplyInputSchema))
    input: { body: string; spoiler: boolean },
  ) {
    return communityReplyMutationSchema.parse(
      await this.community.changeReply(
        req.frameUser!.id,
        params.replyId,
        input,
      ),
    );
  }

  @Delete('community/replies/:replyId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(SessionGuard, LibraryIdentityGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async removeReply(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReplyParamsSchema))
    params: { replyId: string },
    @Body(new ZodValidationPipe(emptyQuerySchema)) body: Record<string, never>,
  ) {
    void body;
    return communityReplyMutationSchema.parse(
      await this.community.changeReply(req.frameUser!.id, params.replyId),
    );
  }
}
export { CommunityProductionGuard, OptionalSessionGuard };
