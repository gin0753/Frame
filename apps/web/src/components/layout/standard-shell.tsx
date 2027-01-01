import type { ComponentProps, ReactNode } from 'react';
import { Header } from './header';
import { Footer } from './footer';

/** Standard-page chrome and background boundary; auth state stays in RootLayout. */
export function StandardShell({
  children,
  context = 'home',
  signInHref,
  className,
  additionalAttribution,
}: {
  children: ReactNode;
  context?: Exclude<ComponentProps<typeof Header>['context'], 'detail'>;
  signInHref?: string;
  className?: string;
  additionalAttribution?: ReactNode;
}) {
  return (
    <div
      id={context === 'home' ? 'top' : undefined}
      className={`standard-shell ${className ?? ''}`}
      data-standard-shell
    >
      <div
        className="header-scroll-marker"
        data-header-boundary
        aria-hidden="true"
      />
      <Header context={context} signInHref={signInHref} />
      {children}
      <Footer
        homeHref={context === 'home' ? '#top' : '/#top'}
        showAssetCredits={false}
        additionalAttribution={additionalAttribution}
      />
    </div>
  );
}
