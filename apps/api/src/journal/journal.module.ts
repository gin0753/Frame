import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogModule } from '../catalog/catalog.module';
import { DatabaseModule } from '../database/database.module';
import { LibraryModule } from '../library/library.module';
import {
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} from '../library/library.controller';
import { JournalController } from './journal.controller';
import { JournalService } from './journal.service';
import { JournalProductionGuard } from './journal-production.guard';

@Module({
  imports: [AuthModule, CatalogModule, DatabaseModule, LibraryModule],
  controllers: [JournalController],
  providers: [
    JournalService,
    LibraryIdentityGuard,
    LibraryIsolationGuard,
    JournalProductionGuard,
  ],
})
export class JournalModule {}
