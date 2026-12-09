import {
  Body,
  Controller,
  Header,
  Inject,
  Patch,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import {
  authResponseSchema,
  updateProfileRequestSchema,
  type UpdateProfileRequest,
} from '@frame/contracts';
import { AUTH_THROTTLE, MutationGuard } from '../auth/mutation.guard';
import { SessionGuard, type AuthenticatedRequest } from '../auth/session.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { UsersService } from './users.service';

@Controller('me')
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Patch()
  @UseGuards(SessionGuard, MutationGuard)
  @SetMetadata(AUTH_THROTTLE, 'profile')
  @Header('Cache-Control', 'private, no-store')
  async updateProfile(
    @Req() request: AuthenticatedRequest,
    @Body(new ZodValidationPipe(updateProfileRequestSchema))
    input: UpdateProfileRequest,
  ) {
    return authResponseSchema.parse({
      user: await this.users.updateProfile(request.frameUser!.id, input),
    });
  }
}
