import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AuthConfig } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MutationGuard } from './mutation.guard';
import { SessionGuard } from './session.guard';
import { IdentityService } from './identity.service';
@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [AuthConfig, AuthService, IdentityService, MutationGuard, SessionGuard],
})
export class AuthModule {}
