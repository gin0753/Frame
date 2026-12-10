import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';
import { DatabaseModule } from './database/database.module';
import { CatalogModule } from './catalog/catalog.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
@Module({ imports: [HealthModule, DatabaseModule, CatalogModule, AuthModule, UsersModule] })
export class AppModule {}
