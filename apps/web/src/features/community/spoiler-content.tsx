'use client';
import { Button } from '@/components/ui/button';

import { useId } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import s from './community.module.css';

export function SpoilerContent({
  body,
  spoiler,
  revealed,
  disclose,
  kind = 'review',
}: {
  body: string;
  spoiler: boolean;
  revealed: boolean;
  disclose: (value: boolean) => void;
  kind?: 'review' | 'reply';
}) {
  const contentId = useId(),
    Icon = revealed ? Eye : EyeOff;
  if (!spoiler) return <p className={s.body}>{body}</p>;
  return (
    <div>
      <div className={s.spoilerBar}>
        <span>
          <Icon size={15} aria-hidden="true" /> Contains spoilers
        </span>
        <Button
          size="context"
          variant="link"
          type="button"
          aria-label={revealed ? 'Hide spoilers' : `Reveal ${kind}`}
          aria-expanded={revealed}
          aria-controls={contentId}
          onClick={() => disclose(!revealed)}
        >
          {revealed ? 'Hide' : 'Reveal'}
        </Button>
      </div>
      <div id={contentId}>
        {revealed && <p className={`${s.body} ${s.spoilerBody}`}>{body}</p>}
      </div>
    </div>
  );
}
