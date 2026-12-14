/* eslint-disable @next/next/no-img-element -- Decorative validated Library artwork uses the existing poster fallback. */
import type { LibraryArtwork } from '@/components/visual/library-grid-motion/library-artwork';
import styles from './personal-library.module.css';

export function CinematicBackdrop({
  artwork,
  onArtworkError,
}: {
  artwork: LibraryArtwork[];
  onArtworkError: (id: string) => void;
}) {
  return (
    <div
      className={`${styles.cinematicBackdrop} ${artwork.length === 1 ? styles.cinematicSingle : styles.cinematicDiptych}`}
    >
      {artwork.map((item) => (
        <img
          key={item.movieId}
          data-movie-id={item.movieId}
          src={item.src}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={(event) => {
            event.currentTarget.style.visibility = '';
          }}
          onError={(event) => {
            const image = event.currentTarget;
            if (
              item.fallbackSrc &&
              image.getAttribute('src') !== item.fallbackSrc
            )
              image.src = item.fallbackSrc;
            else {
              image.style.visibility = 'hidden';
              onArtworkError(item.movieId);
            }
          }}
        />
      ))}
      <div className={styles.cinematicShade} />
    </div>
  );
}
