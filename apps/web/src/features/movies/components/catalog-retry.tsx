'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

/** Refresh the no-store server read; the GET form remains a no-JS fallback. */
export function CatalogRetry({
  action,
  values,
}: {
  action: string;
  values: Record<string, string | undefined>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <form
      action={action}
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) startTransition(() => router.refresh());
      }}
    >
      {Object.entries(values)
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
      <Button
        aria-busy={pending}
        variant="secondary"
        className="rounded-md"
        type="submit"
        disabled={pending}
        loadingLabel={'Retrying…'}
      >
        {'Try again'}
      </Button>
      {pending && (
        <span className="sr-only" role="status">
          Refreshing films…
        </span>
      )}
    </form>
  );
}
