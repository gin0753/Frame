'use client';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

/** Local form drafts only. The URL and the existing page/query own committed results. */
export function useReactiveFilters<T>(
  initial: T,
  location: string,
  filterHref: string | null,
  validate: (fields: T) => { href: string | null; error?: string },
  lifecycle = 0,
) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [form, setForm] = useState({
    location,
    lifecycle,
    fields: initial,
    targets: [] as string[],
    revision: 0,
    edited: false,
  });
  let current = form;
  if (form.location !== location || form.lifecycle !== lifecycle) {
    const own =
      form.lifecycle === lifecycle ? form.targets.indexOf(location) : -1;
    current = {
      location,
      lifecycle,
      fields: own >= 0 ? form.fields : initial,
      targets: own >= 0 ? form.targets.slice(own + 1) : [],
      revision: form.revision + (own >= 0 ? 0 : 1),
      edited: own >= 0 ? form.edited : false,
    };
    setForm(current);
  }
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  // External history/navigation and account remounts retire uncommitted intent.
  useEffect(() => {
    clearTimeout(timer.current);
  }, [current.revision]);
  useEffect(() => {
    const leave = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('a[href]'))
        clearTimeout(timer.current);
    };
    const history = () => {
      clearTimeout(timer.current);
      // Back/Forward may restore the same observed URL while a newer local
      // transition is still pending. It must retire that intent regardless.
      setForm((previous) => ({
        ...previous,
        location: '',
        targets: [],
        revision: previous.revision + 1,
      }));
    };
    document.addEventListener('click', leave, true);
    window.addEventListener('popstate', history);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('click', leave, true);
      window.removeEventListener('popstate', history);
    };
  }, []);
  function commit(fields: T, force = false) {
    const result = validate(fields);
    if (!result.href) return;
    const href = result.href;
    const latest = current.targets.at(-1);
    if (href === latest || (!force && !latest && href === filterHref)) return;
    startTransition(() => {
      setForm((previous) => ({
        ...previous,
        targets: [...previous.targets, href],
      }));
      router.push(href, { scroll: false });
    });
  }
  function change(fields: T, immediate: boolean) {
    cancel();
    setForm((previous) => ({ ...previous, fields, edited: true }));
    if (immediate) commit(fields);
    else timer.current = setTimeout(() => commit(fields), 500);
  }
  const validation = validate(current.fields);
  return {
    fields: current.fields,
    error: validation.error,
    updating:
      pending ||
      (current.edited && !!validation.href && validation.href !== filterHref),
    change,
    cancel,
    submit: () => {
      cancel();
      commit(current.fields);
    },
    reset: (fields: T) => {
      cancel();
      setForm((previous) => ({
        ...previous,
        fields,
        targets: [],
        edited: true,
      }));
      // Supersede an already-dispatched navigation even if the URL is still default.
      commit(
        fields,
        current.targets.length > 0 || validate(fields).href !== location,
      );
    },
  };
}
