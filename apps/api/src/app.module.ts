import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { DatabaseModule } from './database/database.module';
import { CatalogModule } from './catalog/catalog.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { LibraryModule } from './library/library.module';
import { JournalModule } from './journal/journal.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { CommunityModule } from './community/community.module';
@Module({
  imports: [
    HealthModule,
    DatabaseModule,
    CatalogModule,
    AuthModule,
    UsersModule,
    LibraryModule,
    JournalModule,
    RecommendationsModule,
    CommunityModule,
  ],
})
export class AppModule {}
