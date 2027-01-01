import Link from 'next/link';
import type { ReactNode } from 'react';
import Image from 'next/image';
import { assetCredits } from '@/features/movies/data/asset-credits';
export function Footer({
  homeHref = '#top',
  showAssetCredits = true,
  additionalAttribution,
}: {
  homeHref?: string;
  showAssetCredits?: boolean;
  additionalAttribution?: ReactNode;
}) {
  return (
    <footer className="site-footer">
      <div className="footer-inner container-shell">
        <div className="footer-branding">
          <Link href={homeHref} className="brand" aria-label="FRAME home">
            FRAME<span>.</span>
          </Link>
          <p>
            For the love of the <em>frame.</em>
          </p>
        </div>
        <div className="footer-attribution">
          <div className="footer-tmdb" role="group" aria-label="TMDB credits">
            <a
              href="https://www.themoviedb.org"
              className="inline-flex min-h-11 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
            >
              <Image
                src="/images/brands/tmdb.svg"
                alt="TMDB — The Movie Database"
                width={120}
                height={10}
                className="h-auto w-30"
                unoptimized
              />
            </a>
            <p>
              This product uses the TMDB API but is not endorsed or certified by
              TMDB.
            </p>
          </div>

          {showAssetCredits && (
            <details id="credits" className="asset-credits">
              <summary>
                Imagery © Blender Foundation · Creative Commons Attribution
              </summary>
              <p>
                Film imagery © Blender Foundation, used under Creative Commons
                Attribution. Stills resized, compressed and cropped;
                poster-format artwork is a FRAME crop, not an official release
                poster. FRAME is an independent prototype with no Blender
                affiliation.
              </p>
              <ul>
                {assetCredits.map((credit) => (
                  <li key={credit.title}>
                    <a href={credit.source}>{credit.title}</a> —{' '}
                    <a href={credit.policy}>{credit.license}</a>
                  </li>
                ))}
              </ul>
              <p>
                See each project’s linked policy for its attribution and license
                terms.
              </p>
            </details>
          )}
          {additionalAttribution}
        </div>
        <p className="footer-bottom">
          © 2026 FRAME ·{' '}
          <a href="/third-party-notices.txt">Third-party notices</a>
        </p>
      </div>
    </footer>
  );
}
