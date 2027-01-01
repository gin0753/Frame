import Link from 'next/link';
import { ArrowRight, Home } from 'lucide-react';
import { StandardShell } from '@/components/layout/standard-shell';
import { Button } from '@/components/ui/button';
import styles from './not-found.module.css';

export default function NotFound() {
  return (
    <StandardShell context="account">
      <main id="main" className={`${styles.main} container-shell`}>
        <div className={styles.copy}>
          <p className={styles.code}>404</p>
          <p className="eyebrow">A MOMENT BETWEEN SCENES</p>
          <h1>
            A little out of <em>frame.</em>
          </h1>
          <p className={styles.description}>
            This page couldn’t be found. There’s still a world of cinema to
            explore.
          </p>
          <div className={styles.actions}>
            <Button asChild>
              <Link href="/discover">
                Discover films <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </Button>
            <Button variant="secondary" asChild>
              <Link href="/">
                <Home size={16} aria-hidden="true" />
                Back to Homepage
              </Link>
            </Button>
          </div>
        </div>
      </main>
    </StandardShell>
  );
}
