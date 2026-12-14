import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getCatalogGenres } from '@/lib/server/catalog';
import {
  LibraryOpening,
  PersonalLibraryPage,
} from '@/features/library/personal-library-page';

export const metadata: Metadata = {
  title: 'My library — FRAME',
  robots: { index: false, follow: false },
};

async function LibraryContent() {
  const genres = await getCatalogGenres().catch(() => null);
  return <PersonalLibraryPage genres={genres?.items ?? null} />;
}

export default function Page() {
  return (
    <Suspense fallback={<LibraryOpening />}>
      <LibraryContent />
    </Suspense>
  );
}
