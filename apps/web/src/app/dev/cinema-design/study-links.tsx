import styles from './cinema-design.module.css';

export function StudyLinks() {
  return (
    <nav
      className={styles.studyLinks}
      aria-label="Stage 7.1 design experiments"
    >
      <a href="/dev/library-design">Library &amp; Movie Details</a>
      <a href="/dev/movie-detail-design">Movie Details · full page</a>
      <a href="/dev/search-design">Search</a>
      <a href="/dev/discover-design">Discover</a>
      <a href="/dev/homepage-design">Homepage unavailable</a>
    </nav>
  );
}
