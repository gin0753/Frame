'use client';
import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { googleAvatarUrlSchema } from '@frame/contracts';
import styles from './avatar.module.css';

export function Avatar({
  name,
  avatarUrl,
  small = false,
}: {
  name: string;
  avatarUrl: string | null;
  small?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const picture = googleAvatarUrlSchema.safeParse(avatarUrl);
  const source =
    picture.success && picture.data !== failed ? picture.data : null;
  const initials = name
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase();
  return (
    <span
      className={`${styles.avatar} ${small ? styles.small : ''}`}
      aria-hidden="true"
      data-photo={Boolean(source)}
    >
      {source ? (
        // Direct provider loading is deliberate: never pass this URL to Next's image proxy.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={source}
          src={source}
          width={112}
          height={112}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(source)}
        />
      ) : initials ? (
        <span>{initials}</span>
      ) : (
        <UserRound strokeWidth={1.25} />
      )}
    </span>
  );
}
