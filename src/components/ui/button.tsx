import * as React from 'react';
import { cn } from '@/lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost' | 'hud' | 'icon';
  size?: 'sm' | 'md' | 'icon';
  active?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'md', active = false, type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        data-active={active || undefined}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors select-none cursor-pointer disabled:pointer-events-none disabled:opacity-45',
          size === 'sm' && 'h-8 px-2.5 text-xs rounded-lg',
          size === 'md' && 'h-9 px-3 text-[13px] rounded-lg',
          size === 'icon' && 'h-8 w-8 rounded-lg p-0',
          variant === 'default' &&
            'border border-[var(--border)] bg-[var(--surface-solid)] text-[var(--ink)] hover:bg-[var(--surface-hover)] hover:border-[var(--border-strong)]',
          variant === 'primary' &&
            'border border-transparent bg-[var(--accent)] text-white dark:text-[#08131d] hover:bg-[var(--accent-hover)]',
          variant === 'ghost' &&
            'border border-transparent bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]',
          variant === 'hud' &&
            'border border-transparent bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]',
          variant === 'icon' &&
            'border border-transparent bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)]',
          active &&
            'bg-[var(--accent-soft)] text-[var(--accent-ink)] border-[var(--accent)]/35 hover:bg-[var(--accent-soft)]',
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
