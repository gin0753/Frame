import type { Metadata } from 'next';
import { ForYou } from './for-you';

export const metadata: Metadata = {
  title: 'For You — FRAME',
  description: 'A closer look at your next film.',
  robots: { index: false, follow: true },
};

export default function ForYouPage() {
  return <ForYou />;
}
