import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';
import styles from './button.module.css';
import { Spinner } from './loading-indicator';

export const buttonVariants = cva(
  `${styles.button} inline-flex items-center justify-center gap-2 text-sm font-medium transition-colors duration-[var(--motion-fast)] ease-[var(--motion-ease)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[var(--accent-champagne)] not-disabled:active:brightness-95 disabled:pointer-events-none disabled:opacity-40`,
  {
    variants: {
      variant: {
        default: '',
        primary: '',
        light:
          'rounded-md bg-foreground text-background not-disabled:hover:bg-white',
        secondary: '',
        tertiary: '',
        link: '',
        selected: '',
        destructive: '',
        'destructive-outline': '',
        'destructive-ghost': '',
        ghost: '',
        header:
          'text-foreground not-disabled:hover:bg-white/8 disabled:text-muted-foreground disabled:opacity-40',
        control:
          'border border-border bg-background/90 text-foreground not-disabled:hover:bg-white/8 disabled:text-muted-foreground',
      },
      size: {
        default: 'min-h-11 rounded-full px-5',
        icon: 'size-12 min-h-11 min-w-12 shrink-0 rounded-full p-0 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-2',
        context: '',
      },
    },
    compoundVariants: [{ variant: 'light', class: 'rounded-md' }],
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export function Button({
  className,
  variant,
  size,
  asChild = false,
  loadingLabel,
  children,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loadingLabel?: React.ReactNode;
  }) {
  const Comp = asChild ? Slot : 'button';
  const semantic = !['header', 'control', 'light'].includes(
    variant ?? 'default',
  );
  const resolved =
    variant === 'tertiary'
      ? 'link'
      : !variant || variant === 'default'
        ? 'primary'
        : variant;
  // Reserve the decorative slot in both states. Slot composition and icon-only
  // controls retain their existing child/geometry contract.
  const loadingFeedback =
    !asChild && size !== 'icon' && props['aria-busy'] !== undefined;
  const busy = props['aria-busy'] === true || props['aria-busy'] === 'true';
  return (
    <Comp
      data-slot="button"
      data-variant={resolved}
      data-semantic={semantic || undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      disabled={
        !asChild &&
        (props.disabled ||
          props['aria-busy'] === true ||
          props['aria-busy'] === 'true')
          ? true
          : props.disabled
      }
    >
      {asChild ? (
        children
      ) : (
        <>
          {loadingFeedback && (
            <span className={styles.loadingSlot} aria-hidden="true">
              <Spinner />
            </span>
          )}
          {loadingFeedback ? (
            <span className={styles.loadingLabel} data-loading-label="">
              {loadingLabel !== undefined ? (
                <span className={styles.loadingText}>
                  <span aria-hidden={busy}>{children}</span>
                  <span aria-hidden={!busy}>{loadingLabel}</span>
                </span>
              ) : (
                children
              )}
            </span>
          ) : (
            children
          )}
        </>
      )}
    </Comp>
  );
}
