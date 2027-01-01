'use client';
import { Button } from '@/components/ui/button';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import styles from './search.module.css';

/** Native GET keeps explicit submission; history restores the committed URL value. */
export function SearchField({
  value,
  invalid,
}: {
  value: string;
  invalid: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [hasValue, setHasValue] = useState(!!value);
  useEffect(() => {
    const form = input.current?.form;
    const button = form?.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    );
    let pending = false;
    const restore = () => {
      if (input.current) input.current.value = value;
      setHasValue(!!value);
      pending = false;
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    };
    const submit = (event: Event) => {
      if (pending) {
        event.preventDefault();
        return;
      }
      pending = true;
      if (button) {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
      }
    };
    if (input.current) input.current.value = value;
    form?.addEventListener('submit', submit);
    window.addEventListener('pageshow', restore);
    return () => {
      form?.removeEventListener('submit', submit);
      window.removeEventListener('pageshow', restore);
    };
  }, [value]);
  return (
    <>
      <input
        ref={input}
        id="film-title"
        type="search"
        name="q"
        defaultValue={value}
        maxLength={200}
        placeholder="Enter a film title"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? 'search-validation' : undefined}
        onInput={(event) => setHasValue(!!event.currentTarget.value)}
      />
      <noscript>
        <style>{`.${styles.clear} { display: none; }`}</style>
      </noscript>
      <Button
        size="context"
        variant="ghost"
        type="button"
        className={styles.clear}
        aria-label="Clear search"
        disabled={!hasValue}
        onClick={() => {
          if (input.current) {
            input.current.value = '';
            input.current.focus();
          }
          setHasValue(false);
        }}
      >
        <X size={16} aria-hidden="true" />
      </Button>
    </>
  );
}
