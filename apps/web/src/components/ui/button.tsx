import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full text-sm font-medium transition-colors duration-[var(--motion-fast)] ease-[var(--motion-ease)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[var(--accent-champagne)] not-disabled:active:brightness-95 disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--accent-champagne)] text-primary-foreground not-disabled:hover:bg-[color-mix(in_srgb,var(--accent-champagne),white_8%)]',
        light:
          'rounded-md bg-foreground text-background not-disabled:hover:bg-white',
        secondary:
          'border border-border bg-surface text-foreground not-disabled:hover:bg-white/8',
        tertiary: 'text-muted-foreground not-disabled:hover:text-foreground',
        destructive:
          'text-muted-foreground not-disabled:hover:text-[color-mix(in_srgb,var(--destructive)_60%,var(--text-primary))]',
        ghost: 'text-foreground not-disabled:hover:bg-white/8',
        header:
          'text-foreground not-disabled:hover:bg-white/8 disabled:text-muted-foreground disabled:opacity-40',
        control:
          'border border-border bg-background/90 text-foreground not-disabled:hover:bg-white/8 disabled:text-muted-foreground',
      },
      size: {
        default: 'px-5',
        icon: 'size-12 min-w-12 shrink-0 p-0 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:stroke-2',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
