'use client';
import * as Dialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import { Copy, Trash2, TriangleAlert, EyeOff } from 'lucide-react';
import modal from '../reviews/review.module.css';
import s from './community.module.css';

export type ConfirmationKind =
  'discard' | 'copy' | 'delete' | 'deleteReply' | 'hide';
const confirmations = {
  hide: {
    title: 'Hide this content?',
    description:
      'It will be removed from public view. Hidden reviews also suppress their discussion and FRAME rating. You can restore it later.',
    action: 'Hide content',
    icon: EyeOff,
    destructive: true,
  },
  discard: {
    title: 'Discard changes?',
    description: 'Your unsaved changes will be lost.',
    action: 'Discard changes',
    icon: TriangleAlert,
    destructive: true,
  },
  copy: {
    title: 'Replace this draft?',
    description:
      'Your private review text will replace this draft. Your Journal stays unchanged.',
    action: 'Replace draft',
    icon: Copy,
    destructive: false,
  },
  delete: {
    title: 'Delete public review?',
    description:
      'Your public review is removed. Surviving replies remain in an anonymous thread. Your private Journal stays unchanged.',
    action: 'Delete review',
    icon: Trash2,
    destructive: true,
  },
  deleteReply: {
    title: 'Delete reply?',
    description: 'This removes your reply. Other replies stay unchanged.',
    action: 'Delete reply',
    icon: Trash2,
    destructive: true,
  },
};

export function CommunityConfirmation({
  kind,
  busy,
  cancel,
  accept,
  restoreFocus,
  cancelLabel = 'Keep editing',
}: {
  kind: ConfirmationKind;
  busy: boolean;
  cancel: () => void;
  accept: () => void;
  restoreFocus: () => void;
  cancelLabel?: string;
}) {
  const safeAction = useRef<HTMLButtonElement>(null);
  const content = confirmations[kind],
    Icon = content.icon;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) cancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={`${modal.overlay} ${s.confirmationOverlay}`}
        />
        <Dialog.Content
          role="alertdialog"
          className={s.confirmationPanel}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            safeAction.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!busy) cancel();
          }}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <span className={s.confirmationIcon} aria-hidden="true">
            <Icon size={21} />
          </span>
          <Dialog.Title className={s.confirmationTitle}>
            {content.title}
          </Dialog.Title>
          <Dialog.Description className={s.confirmationDescription}>
            {content.description}
          </Dialog.Description>
          <div className={s.confirmationButtons}>
            <button
              type="button"
              ref={safeAction}
              className={modal.secondary}
              disabled={busy}
              onClick={cancel}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              className={`${modal.primary} ${content.destructive ? modal.destructive : ''}`}
              disabled={busy}
              onClick={accept}
            >
              {content.action}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
