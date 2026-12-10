import type { Metadata } from 'next';
import { EmailExperience } from '@/features/auth/email-experience';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Check your email | FRAME',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default function Page() {
  return <EmailExperience mode="check" />;
}
