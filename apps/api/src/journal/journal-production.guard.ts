import {
  CanActivate,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

// Journal activation is a separate release decision; Library's gate does not
// authorize it. There is deliberately no production override in this stage.
@Injectable()
export class JournalProductionGuard implements CanActivate {
  canActivate() {
    if (process.env.NODE_ENV === 'production')
      throw new ServiceUnavailableException();
    return true;
  }
}
