import { notFound } from 'next/navigation';
import Link from 'next/link';
import { AuthMotionLab } from './auth-motion-lab';
import styles from './auth-motion.module.css';

export default function AuthMotionPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <main id="main" className={styles.page}>
      <div className={styles.top}><Link href="/" className={styles.brand}>FRAME<span>.</span></Link><span>DEVELOPMENT / MOTION STUDY</span></div>
      <AuthMotionLab />
    </main>
  );
}
