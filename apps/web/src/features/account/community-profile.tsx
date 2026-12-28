'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Avatar } from '@/components/identity/avatar';
import { useAuth } from '../auth/provider';
import { useJournalDeps } from '../ratings/hooks';
import { communityIdentityOptions } from '../community/queries';
import { CommunityEditor } from '../community/community-editor';
import styles from './account.module.css';

export function CommunityProfile() {
  const { scope } = useAuth();
  if (process.env.NODE_ENV === 'production') return null;
  return <Profile key={`${scope.userId}:${scope.generation}`} />;
}

function Profile() {
  const deps = useJournalDeps();
  const identity = useQuery(communityIdentityOptions(deps));
  const [editing, setEditing] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const name = identity.data?.communityDisplayName;
  return (
    <section
      className={styles.communityProfile}
      aria-labelledby="community-profile-heading"
    >
      <h2 id="community-profile-heading">Community profile</h2>
      <p className={styles.communityGuidance}>
        Your public identity on reviews and discussions. Independent of your
        private display name.
      </p>
      {identity.isPending ? (
        <p role="status">Loading your public name…</p>
      ) : identity.isError ? (
        <div role="alert">
          <p>Your community profile could not be loaded.</p>
          <button
            className={styles.textAction}
            type="button"
            onClick={() => void identity.refetch()}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className={styles.communityIdentity}>
          <Avatar name={name ?? ''} avatarUrl={null} small />
          <p>{name ?? 'No public name yet'}</p>
          <button
            ref={opener}
            className={styles.textAction}
            type="button"
            onClick={() => setEditing(true)}
          >
            {name ? 'Edit' : 'Set up public name'}
          </button>
        </div>
      )}
      {editing && (
        <CommunityEditor
          nameOnly
          opener={opener}
          close={() => setEditing(false)}
        />
      )}
    </section>
  );
}
