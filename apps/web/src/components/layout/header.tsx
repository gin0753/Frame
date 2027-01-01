'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Menu, X, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DetailLibraryLink } from '@/features/library/detail-library-link';
import {
  DesktopAccount,
  MobileAccount,
  useHeaderAccount,
} from './header-account';

const links = [
  { href: '/discover', label: 'Discover' },
  { href: '/for-you', label: 'For You' },
];

export function Header({
  context = 'home',
  signInHref,
}: {
  context?:
    | 'home'
    | 'search'
    | 'discover'
    | 'detail'
    | 'account'
    | 'library'
    | 'for-you';
  signInHref?: string;
}) {
  const account = useHeaderAccount();
  const root = useRef<HTMLElement>(null);
  const [scrollState, setScrollState] = useState({ context, scrolled: false });
  const scrolled = scrollState.context === context && scrollState.scrolled;
  useEffect(() => {
    if (context === 'detail') return;
    const boundary = root.current
      ?.closest('[data-standard-shell]')
      ?.querySelector('[data-header-boundary]');
    if (!boundary || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      setScrollState({ context, scrolled: entry.boundingClientRect.top < 0 });
    });
    observer.observe(boundary);
    return () => observer.disconnect();
  }, [context]);
  const accountSignInHref =
    signInHref ?? (context === 'library' ? '/login?next=%2Flibrary' : '/login');
  const navigationLinks = links;
  const current = (href: string) =>
    (context === 'discover' && href === '/discover') ||
    (context === 'for-you' && href === '/for-you') ||
    (context === 'library' && href === '/library');
  const searchPage = context === 'search';
  const secondary = context !== 'home';
  const home = secondary ? '/' : '';
  const destination = (href: string) =>
    href.startsWith('/') ? href : home + href;
  return (
    <header
      ref={root}
      className={`site-header${secondary ? ' site-header-page' : ' site-header-home'}${context === 'detail' ? ' detail-site-header' : ''}`}
      data-scrolled={context === 'detail' ? undefined : scrolled}
    >
      <div className="header-inner container-shell">
        <Link href={`${home}#top`} aria-label="FRAME home" className="brand">
          FRAME<span>.</span>
        </Link>
        <nav aria-label="Main navigation" className="desktop-nav">
          {navigationLinks.map((link) => (
            <Link
              className={`nav-link ${current(link.href) ? 'nav-current' : ''}`}
              key={link.href}
              aria-current={current(link.href) ? 'page' : undefined}
              href={destination(link.href)}
            >
              {link.label}
            </Link>
          ))}
          <DetailLibraryLink
            iconOnly={false}
            className={`nav-link ${current('/library') ? 'nav-current' : ''}`}
            aria-current={current('/library') ? 'page' : undefined}
          />
        </nav>
        <div className="header-actions">
          <Button
            variant="header"
            size="icon"
            className={
              searchPage ? 'header-search text-primary' : 'header-search'
            }
            asChild
          >
            <Link
              href="/search"
              aria-label="Search"
              aria-current={searchPage ? 'page' : undefined}
            >
              <Search aria-hidden="true" />
            </Link>
          </Button>
          <DesktopAccount
            account={account}
            signInHref={accountSignInHref}
            className={
              context === 'detail' ? 'detail-header-account' : undefined
            }
          />
          <Dialog.Root>
            <Dialog.Trigger asChild>
              <Button
                variant="header"
                size="icon"
                className="md:hidden"
                aria-label="Open navigation"
              >
                <Menu aria-hidden="true" />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="dialog-overlay" />
              <Dialog.Content className="mobile-dialog">
                <Dialog.Title className="brand">FRAME.</Dialog.Title>
                <Dialog.Description className="mt-3 text-sm text-muted-foreground">
                  Find a different perspective on cinema.
                </Dialog.Description>
                <Dialog.Close asChild>
                  <Button
                    variant="header"
                    size="icon"
                    aria-label="Close navigation"
                    className="dialog-close"
                  >
                    <X aria-hidden="true" />
                  </Button>
                </Dialog.Close>
                <nav
                  aria-label="Mobile navigation"
                  className="mt-12 flex flex-col gap-6"
                >
                  {navigationLinks.map((link) => (
                    <Dialog.Close key={link.href} asChild>
                      <Link
                        className="py-2 text-xl"
                        href={destination(link.href)}
                        aria-current={current(link.href) ? 'page' : undefined}
                      >
                        {link.label}
                      </Link>
                    </Dialog.Close>
                  ))}
                  <Dialog.Close asChild>
                    <DetailLibraryLink
                      iconOnly={false}
                      className="py-2 text-xl"
                      aria-current={current('/library') ? 'page' : undefined}
                    />
                  </Dialog.Close>
                  <Dialog.Close asChild>
                    <Link
                      className="py-2 text-xl"
                      href="/search"
                      aria-current={searchPage ? 'page' : undefined}
                    >
                      Search
                    </Link>
                  </Dialog.Close>
                </nav>
                <MobileAccount
                  account={account}
                  signInHref={accountSignInHref}
                />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
