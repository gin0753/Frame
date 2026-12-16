import {
  Body,
  BadRequestException,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Header,
  HttpCode,
  Inject,
  Injectable,
  Param,
  Patch,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  SetMetadata,
  UseGuards,
  UnauthorizedException,
} from '@nestjs/common';
import {
  emptyQuerySchema,
  libraryCollectionQuerySchema,
  libraryCollectionResponseSchema,
  libraryMembershipSchema,
  libraryMembershipsQuerySchema,
  libraryMembershipsResponseSchema,
  libraryPatchSchema,
  libraryIdentityHeadersSchema,
  libraryRemovalSchema,
  libraryRemovalResponseSchema,
  type LibraryRemoval,
  movieParamsSchema,
  type LibraryCollectionQuery,
  type LibraryMembershipsQuery,
  type LibraryPatch,
  type MovieParams,
} from '@frame/contracts';
import { AUTH_THROTTLE, MutationGuard } from '../auth/mutation.guard';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { LibraryService } from './library.service';
import { LibraryCollectionService } from './library-collection.service';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class LibraryIdentityGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const parsed = libraryIdentityHeadersSchema.safeParse(request.headers);
    if (!parsed.success) throw new BadRequestException();
    if (parsed.data['x-frame-expected-user-id'] !== request.frameUser?.id)
      throw new UnauthorizedException();
    return true;
  }
}

// Production needs an explicit fresh-population declaration. This is not
// proof of provider rights or authorization to activate the feature.
@Injectable()
export class LibraryIsolationGuard implements CanActivate {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}
  async canActivate() {
    try {
      const url = new URL(process.env.DATABASE_URL ?? '');
      if (process.env.NODE_ENV === 'production') {
        const schema = url.searchParams.get('schema') ?? 'public';
        if (
          process.env.FRAME_LIBRARY_PRODUCTION_ENABLED === 'true' &&
          process.env.FRAME_LIBRARY_PRODUCTION_DATASET === 'fresh' &&
          process.env.FRAME_LIBRARY_DEV_ENABLED === undefined &&
          process.env.FRAME_LIBRARY_DEV_ATTESTATION === undefined &&
          process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE === undefined &&
          ['postgres:', 'postgresql:'].includes(url.protocol) &&
          !!url.hostname &&
          url.pathname.length > 1 &&
          !url.hash &&
          !['frame_dev', 'frame_test'].includes(url.username) &&
          !schema.startsWith('frame_library_dev_') &&
          !!this.db.client &&
          this.db.schema === schema
        )
          return true;
        throw new ServiceUnavailableException();
      }
      if (
        process.env.NODE_ENV === 'test' &&
        process.env.FRAME_LIBRARY_ISOLATED_TEST_MODE === 'true' &&
        url.protocol === 'postgresql:' &&
        url.hostname === '127.0.0.1' &&
        url.username === 'frame_test' &&
        url.pathname === '/frame_test'
      )
        return true;
      const schema = url.searchParams.get('schema') ?? '';
      const attestation = process.env.FRAME_LIBRARY_DEV_ATTESTATION ?? '';
      if (
        process.env.NODE_ENV === 'development' &&
        process.env.FRAME_LIBRARY_DEV_ENABLED === 'true' &&
        url.protocol === 'postgresql:' &&
        url.hostname === '127.0.0.1' &&
        url.username === 'frame_dev' &&
        url.pathname === '/frame_dev' &&
        /^frame_library_dev_[0-9a-f]{32}$/.test(schema) &&
        /^[0-9]+:[0-9]+$/.test(attestation) &&
        this.db.client &&
        this.db.schema === schema
      ) {
        const rows = await this.db.client.$queryRaw<
          Array<{ database_oid: number; schema_oid: number }>
        >`
          SELECT (SELECT oid::int FROM pg_database WHERE datname = current_database()) AS database_oid,
                 (SELECT oid::int FROM pg_namespace WHERE nspname = ${schema}) AS schema_oid`;
        if (
          rows.length === 1 &&
          `${rows[0].database_oid}:${rows[0].schema_oid}` === attestation
        )
          return true;
      }
    } catch {
      /* fail closed */
    }
    throw new ServiceUnavailableException();
  }
}

function membership(row: {
  tmdbMovieId: number;
  inWatchlist: boolean;
  isFavorite: boolean;
  isWatched: boolean;
  viewedOn: Date | null;
}) {
  return {
    tmdbMovieId: row.tmdbMovieId,
    inWatchlist: row.inWatchlist,
    isFavorite: row.isFavorite,
    isWatched: row.isWatched,
    viewedOn: row.viewedOn?.toISOString().slice(0, 10) ?? null,
  };
}

@Controller('me/library')
@UseGuards(SessionGuard, LibraryIdentityGuard, LibraryIsolationGuard)
export class LibraryController {
  constructor(
    @Inject(LibraryService) private readonly library: LibraryService,
    @Inject(LibraryCollectionService)
    private readonly collections: LibraryCollectionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async collection(
    @Req() request: AuthenticatedRequest,
    @Query(new ZodValidationPipe(libraryCollectionQuerySchema))
    query: LibraryCollectionQuery,
  ) {
    const result = await this.collections.collection(
      request.frameUser!.id,
      query,
    );
    return libraryCollectionResponseSchema.parse({
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      items: result.entries.map(({ entry, movie, catalogStatus }) => ({
        ...membership(entry),
        createdAt: entry.createdAt.toISOString(),
        updatedAt: entry.updatedAt.toISOString(),
        movie,
        catalogStatus,
      })),
    });
  }

  @Get('memberships')
  @Header('Cache-Control', 'private, no-store')
  async memberships(
    @Req() request: AuthenticatedRequest,
    @Query(new ZodValidationPipe(libraryMembershipsQuerySchema))
    query: LibraryMembershipsQuery,
  ) {
    return libraryMembershipsResponseSchema.parse(
      await this.library.memberships(
        request.frameUser!.id,
        query.ids.split(',').map(Number),
      ),
    );
  }

  @Patch(':tmdbMovieId')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async patch(
    @Req() request: AuthenticatedRequest,
    @Param(new ZodValidationPipe(movieParamsSchema)) params: MovieParams,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    _query: Record<string, never>,
    @Body(new ZodValidationPipe(libraryPatchSchema)) input: LibraryPatch,
  ) {
    void _query;
    return libraryMembershipSchema.parse(
      membership(
        await this.library.patch(
          request.frameUser!.id,
          Number(params.tmdbMovieId),
          input,
        ),
      ),
    );
  }

  @Post('remove')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'library')
  async remove(
    @Req() request: AuthenticatedRequest,
    @Query(new ZodValidationPipe(emptyQuerySchema))
    _query: Record<string, never>,
    @Body(new ZodValidationPipe(libraryRemovalSchema)) input: LibraryRemoval,
  ) {
    void _query;
    return libraryRemovalResponseSchema.parse(
      await this.library.remove(request.frameUser!.id, input),
    );
  }
}
