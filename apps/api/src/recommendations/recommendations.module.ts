import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import { PreferenceSignalsService } from './preference-signals.service';

// Internal foundation only; no controller or recommendation endpoint yet.
@Module({
  imports: [DatabaseModule, CatalogModule],
  providers: [PreferenceSignalsService],
  exports: [PreferenceSignalsService],
})
export class RecommendationsModule {}
