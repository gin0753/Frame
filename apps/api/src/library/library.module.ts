import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CatalogModule } from '../catalog/catalog.module';
import {
  LibraryController,
  LibraryIdentityGuard,
  LibraryIsolationGuard,
} from './library.controller';
import { LibraryService } from './library.service';
import { LibraryCollectionService } from './library-collection.service';

@Module({
  imports: [AuthModule, DatabaseModule, CatalogModule],
  controllers: [LibraryController],
  exports: [LibraryCollectionService],
  providers: [
    LibraryService,
    LibraryIdentityGuard,
    LibraryIsolationGuard,
    LibraryCollectionService,
  ],
})
export class LibraryModule {}
