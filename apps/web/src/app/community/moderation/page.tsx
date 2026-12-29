import { notFound } from 'next/navigation';
import { ModerationPage } from '@/features/community/moderation-page';
export const metadata = {
  title: 'Community moderation — FRAME',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';
export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <ModerationPage />;
}
