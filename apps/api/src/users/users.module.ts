import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { CatalogModule } from '../catalog/catalog.module';
import {
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} from '../library/library.controller';
import { JournalProductionGuard } from '../journal/journal-production.guard';

@Module({
  imports: [AuthModule, DatabaseModule, CatalogModule],
  controllers: [UsersController],
  providers: [
    UsersService,
    LibraryIdentityGuard,
    LibraryIsolationGuard,
    JournalProductionGuard,
  ],
})
export class UsersModule {}
