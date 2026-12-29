import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { DatabaseModule } from '../database/database.module';
import { LibraryIdentityGuard } from '../library/library.controller';
import {
  CommunityController,
  CommunityProductionGuard,
  OptionalSessionGuard,
} from './community.controller';
import { CommunityService } from './community.service';
import { ModerationService } from './moderation.service';
import { CommunityAdministratorGuard } from './moderation.guard';
import {
  CommunityReportController,
  CommunityModerationController,
} from './moderation.controller';
@Module({
  imports: [AuthModule, CatalogModule, DatabaseModule],
  controllers: [
    CommunityController,
    CommunityReportController,
    CommunityModerationController,
  ],
  providers: [
    CommunityService,
    ModerationService,
    CommunityAdministratorGuard,
    CommunityProductionGuard,
    OptionalSessionGuard,
    LibraryIdentityGuard,
  ],
})
export class CommunityModule {}
