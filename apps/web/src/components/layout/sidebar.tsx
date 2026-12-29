import Link from 'next/link';
import { Home, Search, Compass, Sparkles } from 'lucide-react';
import { DetailLibraryLink } from '@/features/library/detail-library-link';
import { Tooltip } from '@/components/ui/tooltip';

export function Sidebar({
  className,
  showLibrary = true,
}: {
  className: string;
  showLibrary?: boolean;
}) {
  return (
    <nav className={className} aria-label="Film navigation">
      <Tooltip label="Home">
        <Link href="/" aria-label="Home">
          <Home aria-hidden="true" />
        </Link>
      </Tooltip>
      <Tooltip label="Search">
        <a href="/search" aria-label="Search">
          <Search aria-hidden="true" />
        </a>
      </Tooltip>
      <Tooltip label="Discover">
        <a href="/discover" aria-label="Discover">
          <Compass aria-hidden="true" />
        </a>
      </Tooltip>
      <Tooltip label="For You">
        <Link href="/for-you" aria-label="For You">
          <Sparkles aria-hidden="true" />
        </Link>
      </Tooltip>
      {showLibrary && <DetailLibraryLink />}
    </nav>
  );
}
