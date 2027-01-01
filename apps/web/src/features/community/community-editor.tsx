'use client';
import { Button } from '@/components/ui/button';

import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type RefObject } from 'react';
import { Globe2, X } from 'lucide-react';
import { Avatar } from '@/components/identity/avatar';
import {
  communityIdentityInputSchema,
  communityReviewInputSchema,
} from '@frame/contracts';
import { useJournalDeps } from '../ratings/hooks';
import { movieOptions } from '../ratings/queries';
import {
  communityClient,
  CommunityError,
  type PublishedCommunityReview,
} from './client';
import {
  assertCommunityCurrent,
  communityCurrent,
  communityKeys,
  communityIdentityOptions,
} from './queries';
import modal from '../reviews/review.module.css';
import { PublicNameFields, PublicRatingSelector } from './editor-fields';
import {
  CommunityConfirmation,
  type ConfirmationKind,
} from './community-confirmation';
import s from './community.module.css';

type EditorProps = {
  opener: RefObject<HTMLButtonElement | null>;
  close: () => void;
} & (
  | {
      nameOnly: true;
      movieId?: never;
      title?: never;
      artwork?: never;
      review?: never;
    }
  | {
      nameOnly: false;
      movieId: number;
      title: string;
      artwork?: string;
      review: PublishedCommunityReview | null;
      refreshed: () => Promise<void>;
    }
);

export function CommunityEditor(props: EditorProps) {
  const {
    movieId,
    title,
    artwork,
    review = null,
    nameOnly,
    opener,
    close,
  } = props;
  const deps = useJournalDeps();
  const mutationKey = [
    ...communityKeys.root(deps.scope),
    'editor',
    movieId ?? 'identity',
  ];
  const mutation = useMutation({
    mutationKey,
    retry: false,
    mutationFn: async (work: () => Promise<void>) => {
      assertCommunityCurrent(deps);
      await work();
    },
    onSettled: () => {
      if (!communityCurrent(deps))
        for (const retired of deps.client
          .getMutationCache()
          .findAll({ mutationKey, exact: true }))
          deps.client.getMutationCache().remove(retired);
    },
  });
  const identity = useQuery(communityIdentityOptions(deps));
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [body, setBody] = useState(review?.body ?? '');
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [spoiler, setSpoiler] = useState(review?.spoiler ?? false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState({ name: '', rating: '', body: '' });
  const [confirm, setConfirm] = useState<ConfirmationKind | null>(null);
  const field = useId();
  const confirmOpener = useRef<HTMLElement | null>(null);
  const confirmationAccepted = useRef(false);
  const formScroll = useRef<HTMLDivElement>(null);
  const savedScroll = useRef({ top: 0, left: 0 });
  const name = nameDraft ?? identity.data?.communityDisplayName ?? '';
  const length = Array.from(body).length;
  const changed =
    body !== (review?.body ?? '') ||
    rating !== (review?.rating ?? 0) ||
    spoiler !== (review?.spoiler ?? false) ||
    (nameDraft !== null && nameDraft !== identity.data?.communityDisplayName);
  function requestClose() {
    if (!lock.current) {
      if (confirm) return;
      if (changed) askConfirmation('discard');
      else close();
    }
  }
  function askConfirmation(kind: ConfirmationKind) {
    confirmationAccepted.current = false;
    confirmOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    savedScroll.current = {
      top: formScroll.current?.scrollTop ?? 0,
      left: formScroll.current?.scrollLeft ?? 0,
    };
    setConfirm(kind);
  }
  function clearConfirmation() {
    setConfirm(null);
  }
  function restoreConfirmationFocus() {
    if (confirmationAccepted.current) return;
    requestAnimationFrame(() => {
      if (formScroll.current) {
        formScroll.current.scrollTop = savedScroll.current.top;
        formScroll.current.scrollLeft = savedScroll.current.left;
      }
      if (confirmOpener.current?.isConnected)
        confirmOpener.current.focus({ preventScroll: true });
    });
  }
  function focusField(id: string) {
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  }
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      assertCommunityCurrent(deps);
      await mutation.mutateAsync(work);
      return true;
    } catch (error) {
      if (!communityCurrent(deps)) return;
      if (error instanceof CommunityError && error.status === 401)
        deps.invalidateIdentity(deps.scope);
      setMessage(
        error instanceof CommunityError && error.status === 409
          ? 'You already have a review for this film. Close this draft and refresh the community section.'
          : 'This action could not be confirmed. Your draft is still here. Check the saved version before trying again.',
      );
      focusField(`${field}-status`);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function copy() {
    if (props.nameOnly) return;
    clearConfirmation();
    let target = `${field}-status`;
    const copied = await run(async () => {
      const journal = await deps.client.fetchQuery(
        movieOptions(deps, props.movieId),
      );
      assertCommunityCurrent(deps);
      if (!journal.review) {
        setMessage('There is no private review to copy for this film.');
        return;
      }
      setBody(journal.review.body);
      setErrors((previous) => ({ ...previous, body: '' }));
      target = `${field}-body`;
      setMessage(
        'Private text copied into this draft. Your Journal is unchanged. Review it before publishing.',
      );
    });
    if (copied && communityCurrent(deps)) focusField(target);
  }
  async function saveName() {
    const input = communityIdentityInputSchema.safeParse({
      communityDisplayName: name,
    });
    if (!input.success) {
      setErrors((previous) => ({
        ...previous,
        name: 'Choose a public name with 1–100 characters.',
      }));
      focusField(`${field}-name`);
      return;
    }
    setErrors((previous) => ({ ...previous, name: '' }));
    const saved = await run(async () => {
      const saved = await communityClient.setIdentity(
        deps.scope.userId,
        input.data.communityDisplayName,
      );
      assertCommunityCurrent(deps);
      deps.client.setQueryData(communityKeys.identity(deps.scope), saved);
      setNameDraft(null);
      await deps.client.invalidateQueries({
        queryKey: [...communityKeys.root(deps.scope), 'movie'],
        refetchType: 'active',
      });
      assertCommunityCurrent(deps);
      setMessage('Public name saved.');
    });
    if (saved && !nameOnly && communityCurrent(deps))
      focusField(`${field}-rating-1`);
  }
  async function publish() {
    if (props.nameOnly) return;
    setErrors({ name: '', rating: '', body: '' });
    const input = communityReviewInputSchema.safeParse({
      body,
      rating,
      spoiler,
    });
    if (!input.success) {
      const invalid = new Set(input.error.issues.map((issue) => issue.path[0]));
      setErrors({
        name: '',
        rating: invalid.has('rating')
          ? 'Choose an integer rating from 1 to 10.'
          : '',
        body: invalid.has('body')
          ? 'Write 1–5,000 characters after trimming.'
          : '',
      });
      focusField(invalid.has('rating') ? `${field}-rating-1` : `${field}-body`);
      return;
    }
    if (
      !identity.data?.communityDisplayName ||
      name !== identity.data.communityDisplayName
    ) {
      setErrors((previous) => ({
        ...previous,
        name: 'Save your public display name before publishing.',
      }));
      focusField(`${field}-name`);
      return;
    }
    await run(async () => {
      await communityClient.save(
        props.movieId,
        deps.scope.userId,
        input.data,
        review?.id,
      );
      assertCommunityCurrent(deps);
      await props.refreshed();
      assertCommunityCurrent(deps);
      close();
    });
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={modal.overlay} />
        <Dialog.Content
          className={`${modal.modal} ${s.editorModal}`}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            if (!lock.current) {
              if (confirm) clearConfirmation();
              else requestClose();
            }
          }}
          onFocusOutside={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => {
            event.preventDefault();
            requestClose();
          }}
        >
          <div className={`${modal.content} ${s.editorContent}`}>
            <Button
              size="context"
              variant="ghost"
              className={`${modal.icon} ${s.editorClose}`}
              type="button"
              aria-label="Close public review"
              disabled={busy}
              onClick={requestClose}
              inert={!!confirm}
              aria-hidden={confirm ? true : undefined}
            >
              <X size={20} />
            </Button>
            <div
              className={s.formScroll}
              ref={formScroll}
              inert={!!confirm}
              aria-hidden={confirm ? true : undefined}
            >
              <div className={s.editorHeader}>
                {artwork && (
                  <div
                    className={`${modal.art} ${s.headerArt}`}
                    aria-hidden="true"
                  >
                    <div
                      className={modal.artImage}
                      style={{
                        backgroundImage: `url(${JSON.stringify(artwork)})`,
                      }}
                    />
                    <div className={modal.veil} />
                  </div>
                )}
                <div className={s.headerContent}>
                  <div className={`${modal.top} ${s.editorTop}`}>
                    <span className={modal.eyebrow}>
                      FRAME COMMUNITY / {title?.toUpperCase() ?? 'PROFILE'}
                    </span>
                  </div>
                  <Dialog.Title className={modal.title}>
                    {nameOnly
                      ? 'Your public name'
                      : review
                        ? 'Edit your public review'
                        : 'Share your review'}
                  </Dialog.Title>
                  <Dialog.Description className={modal.muted}>
                    <Globe2 size={14} aria-hidden="true" />
                    Public on FRAME · Your private Journal stays separate.
                  </Dialog.Description>
                </div>
              </div>
              <div className={s.editorBody}>
                {!nameOnly && identity.data?.communityDisplayName ? (
                  <div className={s.composerIdentity}>
                    <Avatar
                      name={identity.data.communityDisplayName}
                      avatarUrl={null}
                      small
                    />
                    <div>
                      <strong>{identity.data.communityDisplayName}</strong>
                      <span>Public display name</span>
                    </div>
                  </div>
                ) : (
                  <PublicNameFields
                    id={field + '-name'}
                    value={name}
                    busy={busy}
                    loading={identity.isPending}
                    failed={identity.isError}
                    error={errors.name}
                    change={(value) => {
                      setNameDraft(value);
                      setErrors((previous) => ({ ...previous, name: '' }));
                    }}
                    retry={() => void identity.refetch()}
                    save={nameOnly ? undefined : () => void saveName()}
                  />
                )}
                {!nameOnly && (
                  <>
                    <PublicRatingSelector
                      value={rating}
                      busy={busy}
                      id={`${field}-rating`}
                      error={errors.rating}
                      change={(value) => {
                        setRating(value);
                        setErrors((previous) => ({ ...previous, rating: '' }));
                      }}
                    />
                    <div className={s.draftLabel}>
                      <label htmlFor={`${field}-body`}>
                        Your public review
                      </label>
                      <Button
                        size="context"
                        variant="link"
                        className={modal.textButton}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          body.trim() ? askConfirmation('copy') : void copy()
                        }
                      >
                        Copy private review
                      </Button>
                    </div>
                    <textarea
                      className={s.reviewInput}
                      rows={5}
                      id={`${field}-body`}
                      value={body}
                      disabled={busy}
                      onChange={(event) => {
                        setBody(event.target.value);
                        setErrors((previous) => ({ ...previous, body: '' }));
                      }}
                      aria-describedby={`${field}-count${errors.body ? ` ${field}-body-error` : ''}`}
                      aria-invalid={
                        !!errors.body || Array.from(body.trim()).length > 5000
                      }
                      placeholder="What stayed with you? Share it with the community."
                    />
                    {errors.body && (
                      <p
                        id={`${field}-body-error`}
                        className={s.fieldError}
                        role="alert"
                      >
                        {errors.body}
                      </p>
                    )}
                    <div className={s.draftMeta}>
                      <label className={s.check}>
                        <input
                          type="checkbox"
                          aria-label="This review contains spoilers"
                          checked={spoiler}
                          disabled={busy}
                          onChange={(event) => setSpoiler(event.target.checked)}
                        />
                        Contains spoilers
                      </label>
                      <p id={`${field}-count`} className={modal.counter}>
                        {length.toLocaleString('en-US')} / 5,000
                      </p>
                    </div>
                  </>
                )}
                <p
                  id={`${field}-status`}
                  tabIndex={-1}
                  className={modal.status}
                  role="status"
                >
                  {message}
                </p>
              </div>
            </div>
            {confirm && (
              <CommunityConfirmation
                kind={confirm}
                busy={busy}
                cancel={clearConfirmation}
                restoreFocus={restoreConfirmationFocus}
                accept={() => {
                  confirmationAccepted.current = true;
                  if (confirm === 'discard') close();
                  else if (confirm === 'copy') void copy();
                  else if (review) {
                    clearConfirmation();
                    void run(async () => {
                      await communityClient.remove(
                        review.id,
                        deps.scope.userId,
                      );
                      assertCommunityCurrent(deps);
                      if (!props.nameOnly) await props.refreshed();
                      assertCommunityCurrent(deps);
                      close();
                    });
                  }
                }}
              />
            )}
            <div
              className={`${modal.actions} ${s.editorActions}`}
              inert={!!confirm}
              aria-hidden={confirm ? true : undefined}
            >
              {review && !nameOnly && (
                <Button
                  size="context"
                  variant="destructive-ghost"
                  type="button"
                  className={`${modal.textButton} ${modal.destructiveText} ${s.deleteReview}`}
                  aria-label="Delete public review"
                  disabled={busy}
                  onClick={() => askConfirmation('delete')}
                >
                  Delete review
                </Button>
              )}
              <span className={modal.spacer} />
              <Button
                size="context"
                variant="secondary"
                className={modal.secondary}
                type="button"
                disabled={busy}
                onClick={requestClose}
              >
                {nameOnly ? 'Done' : 'Cancel'}
              </Button>
              {nameOnly ? (
                <Button
                  aria-busy={busy}
                  size="context"
                  variant="primary"
                  className={modal.primary}
                  type="button"
                  disabled={busy || identity.isPending || identity.isError}
                  onClick={() => void saveName()}
                  loadingLabel={'Saving…'}
                >
                  {'Save public name'}
                </Button>
              ) : (
                <Button
                  aria-busy={busy}
                  size="context"
                  variant="primary"
                  className={modal.primary}
                  type="button"
                  disabled={busy || identity.isPending || identity.isError}
                  onClick={() => void publish()}
                  loadingLabel={'Saving…'}
                >
                  {review ? 'Save public review' : 'Publish review'}
                </Button>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
