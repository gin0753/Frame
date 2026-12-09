import { googleAvatarUrlSchema, type PublicUser } from '@frame/contracts';
import type { Prisma } from '../generated/prisma/client';

// Internal selection only. Credential presence is needed for capabilities;
// neither the credential nor identity subjects belong in the public projection.
export const publicUserSelect = {
  id: true,
  email: true,
  displayName: true,
  passwordHash: true,
  deletedAt: true,
  identities: { select: { provider: true, avatarUrl: true } },
} as const satisfies Prisma.UserSelect;

type SelectedUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

export function projectPublicUser(user: SelectedUser): PublicUser {
  const password = Boolean(user.passwordHash);
  const google = user.identities.some(
    (identity) => identity.provider === 'google',
  );
  const avatar = googleAvatarUrlSchema.safeParse(
    user.identities.find((identity) => identity.provider === 'google')
      ?.avatarUrl,
  );
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: avatar.success ? avatar.data : null,
    authentication: {
      providers: [
        ...(password ? ['password' as const] : []),
        ...(google ? ['google' as const] : []),
      ],
      canChangePassword: password && user.deletedAt === null,
    },
  };
}
