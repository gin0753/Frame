import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Sidebar } from '@/components/layout/sidebar';
import styles from './detail.module.css';
export default function NotFound() {
  return (
    <>
      <Header context="detail" />
      <Sidebar className={styles.rail} showLibrary={false} />
      <main id="main" className={styles.state}>
        <p className={styles.eyebrow}>FRAME / FILM</p>
        <h1>Film not found</h1>
        <p>We couldn’t find this film.</p>
        <a href="/discover">Explore films</a>
      </main>
      <Footer homeHref="/" showAssetCredits={false} />
    </>
  );
}
