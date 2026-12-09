import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AuthConfig } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { MutationGuard } from './mutation.guard';
import { SessionGuard } from './session.guard';
import { IdentityService } from './identity.service';
import { OAuthTransactionService } from './oauth-transaction.service';
import { GoogleOAuthConfig } from './google-oauth.config';
import { GoogleOidcService } from './google-oidc.service';
import { GoogleOAuthController } from './google-oauth.controller';
@Module({
  imports: [DatabaseModule],
  exports: [AuthService, AuthConfig, SessionGuard, MutationGuard],
  controllers: [AuthController, GoogleOAuthController],
  providers: [AuthConfig, AuthService, IdentityService, MutationGuard, SessionGuard, GoogleOAuthConfig, OAuthTransactionService, GoogleOidcService],
})
export class AuthModule {}
