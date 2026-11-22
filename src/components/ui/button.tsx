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
        'bg-[#F47C20] text-white hover:bg-[#D9650F] hover:text-white focus-visible:ring-[#F47C20]',
      secondary:
        'bg-[#162657] text-white hover:bg-[#263C83] hover:text-white focus-visible:ring-[#162657]',
      outline:
        'border-2 border-[#162657] bg-white text-[#162657] hover:bg-[#EEF2FF] hover:text-[#162657] focus-visible:ring-[#162657]',
      warning:
        'bg-[#F47C20] text-white hover:bg-[#D9650F] hover:text-white focus-visible:ring-[#F47C20]',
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
