import styles from './loading.module.css';

export default function AuthenticationLoading() {
  return (
    <main id="main" className={styles.page}>
      <p role="status" className={styles.status}>
        Loading your account page
      </p>
      <div className={styles.composition} aria-hidden="true">
        <div className={styles.visual}>
          <span className={styles.brand}>
            FRAME<span>.</span>
          </span>
        </div>
        <div className={styles.form}>
          <div className={styles.placeholders}>
            <div className={styles.heading} />
            <div className={styles.copy} />
            <div className={styles.field} />
            <div className={styles.field} />
            <div className={styles.action} />
          </div>
        </div>
      </div>
    </main>
  );
}
