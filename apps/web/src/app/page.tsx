import { Suspense } from 'react';
import { StandardShell } from '@/components/layout/standard-shell';
import {
  HomepageHero,
  HomepageRail,
  HomepageGenres,
  SectionState,
} from '@/features/movies/components/homepage-sections';
import { createHomepageData } from '@/features/movies/data/homepage';
import PageLoading from '@/components/layout/page-loading';
// Even an unavailable build-time API must not freeze an outage into the Homepage.
export const dynamic = 'force-dynamic';
export default function Home() {
  return (
    <Suspense fallback={<PageLoading />}>
      <HomepageContent />
    </Suspense>
  );
}

async function HomepageContent() {
  const data = createHomepageData();
  return (
    <StandardShell>
      <main id="main">
        <Suspense
          fallback={
            <SectionState id="discover" title="Featured film" hero loading />
          }
        >
          <HomepageHero data={data} />
        </Suspense>
        <div className="discovery-content">
          <Suspense
            fallback={
              <SectionState id="trending" title="Trending Now" loading />
            }
          >
            <HomepageRail data={data} />
          </Suspense>
          <Suspense
            fallback={<SectionState id="films" title="Popular Films" loading />}
          >
            <HomepageRail data={data} popular />
          </Suspense>
          <Suspense
            fallback={
              <SectionState id="genres" title="Browse by Genre" loading />
            }
          >
            <HomepageGenres data={data} />
          </Suspense>
        </div>
      </main>
    </StandardShell>
  );
}
