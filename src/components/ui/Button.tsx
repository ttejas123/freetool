'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          // studio style: pill shape, site purple for the main action, quiet greys for the rest
          "inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ft-purple/40 disabled:opacity-50 disabled:pointer-events-none",
          {
            'bg-ft-purple text-white hover:bg-brand-700': variant === 'primary',
            'bg-ft-mist text-gray-900 hover:bg-ft-lilac dark:bg-white/10 dark:text-white dark:hover:bg-white/15': variant === 'secondary',
            'text-gray-600 hover:bg-ft-mist hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white': variant === 'ghost',
            'bg-red-500 text-white hover:bg-red-600': variant === 'danger',
            'border border-gray-200 bg-transparent text-gray-900 hover:border-gray-900 dark:border-white/15 dark:text-white dark:hover:border-white': variant === 'outline',
            'px-3.5 py-1.5 text-sm': size === 'sm',
            'px-5 py-2 text-sm': size === 'md',
            'px-6 py-3 text-base': size === 'lg',
          },
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
export { cn };

