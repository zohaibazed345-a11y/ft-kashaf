import * as React from 'react';
import { cn } from '@/lib/utils';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'warning';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', ...props }, ref) => {
    const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
      primary:
        'bg-saudi-green text-surface-pure hover:bg-saudi-green-dark focus-visible:ring-saudi-green',
      secondary:
        'bg-slate-deep text-surface-pure hover:bg-slate-800 focus-visible:ring-slate-deep',
      outline:
        'border-2 border-slate-deep bg-surface-pure text-slate-deep hover:bg-surface-muted focus-visible:ring-slate-deep',
      warning:
        'bg-offline-amber text-surface-pure hover:bg-amber-700 focus-visible:ring-offline-amber',
    };

    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex min-h-touch min-w-touch items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
          variantClasses[variant],
          className
        )}
        {...props}
      />
    );
  }
);

Button.displayName = 'Button';
