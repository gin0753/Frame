import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import { PreferenceSignalsService } from './preference-signals.service';
import { CandidateGenerationService } from './candidate-generation.service';
import { AuthModule } from '../auth/auth.module';
import {
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} from '../library/library.controller';
import { JournalProductionGuard } from '../journal/journal-production.guard';
import { RecommendationsController } from './recommendations.controller';

@Module({
  imports: [DatabaseModule, CatalogModule, AuthModule],
  controllers: [RecommendationsController],
  providers: [
    PreferenceSignalsService,
    CandidateGenerationService,
    LibraryIdentityGuard,
    LibraryIsolationGuard,
    JournalProductionGuard,
  ],
  exports: [PreferenceSignalsService, CandidateGenerationService],
})
export class RecommendationsModule {}
