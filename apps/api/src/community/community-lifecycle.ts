import { NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

// Every writer takes the acting User lock first, then parent locks in UUID order.
// Never lock another author's User while holding a parent. FK checks concern the
// already-locked actor; deletion never waits for surviving reply authors.
export async function lockCommunityReview(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "CommunityReview" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!rows.length) throw new NotFoundException();
  return tx.communityReview.findUniqueOrThrow({ where: { id } });
}

export async function removeReviewContent(
  tx: Prisma.TransactionClient,
  id: string,
) {
  await tx.communityReport.deleteMany({ where: { reviewId: id } });
  await tx.communityModerationAudit.updateMany({
    where: { reviewId: id },
    data: { reviewId: null },
  });
  await tx.communityReviewLike.deleteMany({ where: { reviewId: id } });
  if (await tx.communityReply.count({ where: { reviewId: id } })) {
    await tx.communityReview.update({
      where: { id },
      data: {
        state: 'DELETED',
        userId: null,
        rating: null,
        body: null,
        spoiler: false,
      },
    });
  } else await tx.communityReview.delete({ where: { id } });
}

export async function removeAccountCommunity(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const affected = await tx.communityReview.findMany({
    where: { OR: [{ userId }, { replies: { some: { userId } } }] },
    select: { id: true },
  });
  const ids = affected.map((row) => row.id);
  if (ids.length)
    await tx.$queryRaw(Prisma.sql`
    SELECT id FROM "CommunityReview" WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id FOR UPDATE`);
  await tx.communityReply.deleteMany({ where: { userId } });
  await tx.communityReviewLike.deleteMany({ where: { userId } });
  const authored = await tx.communityReview.findMany({
    where: { userId },
    select: { id: true },
  });
  for (const row of authored) await removeReviewContent(tx, row.id);
  await tx.communityReview.deleteMany({
    where: { id: { in: ids }, state: 'DELETED', replies: { none: {} } },
  });
}
