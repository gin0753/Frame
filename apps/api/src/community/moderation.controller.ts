import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  communityTargetParamsSchema,
  communityReportInputSchema,
  communityReportResultSchema,
  communityReplyListQuerySchema,
  communityModerationAccessSchema,
  communityModerationReportsSchema,
  communityModerationHiddenQuerySchema,
  communityModerationHiddenSchema,
  communityModerationHistorySchema,
  communityModerationInputSchema,
  communityModerationResultSchema,
  communityReportParamsSchema,
  emptyQuerySchema,
} from '@frame/contracts';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import { AUTH_THROTTLE, MutationGuard } from '../auth/mutation.guard';
import { LibraryIdentityGuard } from '../library/library.controller';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CommunityProductionGuard } from './community.controller';
import { CommunityAdministratorGuard } from './moderation.guard';
import { ModerationService } from './moderation.service';
type Target = { kind: 'REVIEW' | 'REPLY'; targetId: string };
type Pagination = { offset: string; limit: string };

@Controller('community')
@UseGuards(CommunityProductionGuard, SessionGuard, LibraryIdentityGuard)
export class CommunityReportController {
  constructor(
    @Inject(ModerationService) private readonly moderation: ModerationService,
  ) {}
  @Post('reports/:kind/:targetId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'community-report')
  async report(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityTargetParamsSchema)) target: Target,
    @Body(new ZodValidationPipe(communityReportInputSchema))
    input: {
      reason: 'SPAM' | 'HARASSMENT' | 'INAPPROPRIATE' | 'SPOILERS' | 'OTHER';
      details?: string;
    },
  ) {
    return communityReportResultSchema.parse(
      await this.moderation.report(
        req.frameUser!.id,
        target.kind,
        target.targetId,
        input,
      ),
    );
  }
}

@Controller('community/moderation')
@UseGuards(
  CommunityProductionGuard,
  SessionGuard,
  LibraryIdentityGuard,
  CommunityAdministratorGuard,
)
export class CommunityModerationController {
  constructor(
    @Inject(ModerationService) private readonly moderation: ModerationService,
  ) {}
  @Get('access')
  @Header('Cache-Control', 'private, no-store')
  access(
    @Query(new ZodValidationPipe(emptyQuerySchema))
    query: Record<string, never>,
  ) {
    void query;
    return communityModerationAccessSchema.parse({ allowed: true });
  }
  @Get('reports')
  @Header('Cache-Control', 'private, no-store')
  async reports(
    @Query(new ZodValidationPipe(communityReplyListQuerySchema))
    query: Pagination,
  ) {
    return communityModerationReportsSchema.parse(
      await this.moderation.reports(Number(query.offset), Number(query.limit)),
    );
  }
  @Get('hidden')
  @Header('Cache-Control', 'private, no-store')
  async hidden(
    @Query(new ZodValidationPipe(communityModerationHiddenQuerySchema))
    query: Pagination & { kind: Target['kind'] },
  ) {
    return communityModerationHiddenSchema.parse(
      await this.moderation.hidden(
        query.kind,
        Number(query.offset),
        Number(query.limit),
      ),
    );
  }
  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  async history(
    @Query(new ZodValidationPipe(communityReplyListQuerySchema))
    query: Pagination,
  ) {
    return communityModerationHistorySchema.parse(
      await this.moderation.history(Number(query.offset), Number(query.limit)),
    );
  }
  @Patch('targets/:kind/:targetId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'community-moderation')
  async moderate(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityTargetParamsSchema)) target: Target,
    @Body(new ZodValidationPipe(communityModerationInputSchema))
    input: { state: 'PUBLISHED' | 'HIDDEN' },
  ) {
    return communityModerationResultSchema.parse(
      await this.moderation.moderate(
        req.frameUser!.id,
        target.kind,
        target.targetId,
        input.state,
      ),
    );
  }
  @Post('reports/:reportId/dismiss')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'community-moderation')
  async dismiss(
    @Req() req: AuthenticatedRequest,
    @Param(new ZodValidationPipe(communityReportParamsSchema))
    params: { reportId: string },
    @Body(new ZodValidationPipe(emptyQuerySchema)) body: Record<string, never>,
  ) {
    void body;
    return communityModerationResultSchema.parse(
      await this.moderation.dismiss(req.frameUser!.id, params.reportId),
    );
  }
}
