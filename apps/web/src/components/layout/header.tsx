'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { Menu, X, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DesktopAccount,
  MobileAccount,
  useHeaderAccount,
} from './header-account';

const links = [
  { href: '/discover', label: 'Discover' },
  { href: '/for-you', label: 'For You' },
  { href: '#films', label: 'Films' },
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
  const accountSignInHref =
    signInHref ?? (context === 'library' ? '/login?next=%2Flibrary' : '/login');
  const navigationLinks =
    account.state.status === 'authenticated' ||
    (account.state.status === 'unavailable' && account.state.lastVerifiedUser)
      ? [...links, { href: '/library', label: 'My library' }]
      : links;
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
      className={`site-header${secondary ? ' site-header-page' : ''}${context === 'detail' ? ' detail-site-header' : ''}`}
    >
      <div className="header-inner container-shell">
        <a href={`${home}#discover`} aria-label="FRAME home" className="brand">
          FRAME<span>.</span>
        </a>
        <nav aria-label="Main navigation" className="desktop-nav">
          {navigationLinks.map((link) => (
            <a
              className={`nav-link ${current(link.href) ? 'nav-current' : ''}`}
              key={link.href}
              aria-current={current(link.href) ? 'page' : undefined}
              href={destination(link.href)}
            >
              {link.label}
            </a>
          ))}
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
            <a
              href="/search"
              aria-label="Search"
              aria-current={searchPage ? 'page' : undefined}
            >
              <Search aria-hidden="true" />
            </a>
          </Button>
          <DesktopAccount account={account} signInHref={accountSignInHref} />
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
                      <a
                        className="py-2 text-xl"
                        href={destination(link.href)}
                        aria-current={current(link.href) ? 'page' : undefined}
                      >
                        {link.label}
                      </a>
                    </Dialog.Close>
                  ))}
                  <Dialog.Close asChild>
                    <a
                      className="py-2 text-xl"
                      href="/search"
                      aria-current={searchPage ? 'page' : undefined}
                    >
                      Search
                    </a>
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
