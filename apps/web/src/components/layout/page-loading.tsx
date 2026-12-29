import styles from './page-loading.module.css';

export default function Loading() {
  return (
    <main id="main" className={styles.page}>
      <span className={styles.brand} aria-hidden="true">
        FRAME<span>.</span>
      </span>
      <p role="status" className={styles.status}>
        Loading page
      </p>
    </main>
  );
}
