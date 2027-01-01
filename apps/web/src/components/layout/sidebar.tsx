import Link from 'next/link';
import { Home, Search, Compass, Sparkles } from 'lucide-react';
import { DetailLibraryLink } from '@/features/library/detail-library-link';
import { Tooltip } from '@/components/ui/tooltip';
import { SidebarAccount } from './header-account';

export function Sidebar({
  className,
  showLibrary = true,
  showAccount = false,
}: {
  className: string;
  showLibrary?: boolean;
  showAccount?: boolean;
}) {
  return (
    <nav className={className} aria-label="Film navigation">
      <Tooltip label="Home">
        <Link href="/#top" aria-label="Home">
          <Home aria-hidden="true" />
        </Link>
      </Tooltip>
      <Tooltip label="Search">
        <Link href="/search" aria-label="Search">
          <Search aria-hidden="true" />
        </Link>
      </Tooltip>
      <Tooltip label="Discover">
        <Link href="/discover" aria-label="Discover">
          <Compass aria-hidden="true" />
        </Link>
      </Tooltip>
      <Tooltip label="For You">
        <Link href="/for-you" aria-label="For You">
          <Sparkles aria-hidden="true" />
        </Link>
      </Tooltip>
      {showLibrary && <DetailLibraryLink />}
      {showAccount && <SidebarAccount />}
    </nav>
  );
}
