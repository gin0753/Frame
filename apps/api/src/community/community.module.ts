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
@Module({
  imports: [AuthModule, CatalogModule, DatabaseModule],
  controllers: [CommunityController],
  providers: [
    CommunityService,
    CommunityProductionGuard,
    OptionalSessionGuard,
    LibraryIdentityGuard,
  ],
})
export class CommunityModule {}
