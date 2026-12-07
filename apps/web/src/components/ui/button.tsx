import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
    primary: 'bg-brand text-brand-fg hover:brightness-110 active:brightness-95 shadow-sm',
    secondary: 'bg-surface-2 text-fg hover:bg-border/70',
    outline: 'border border-border bg-surface text-fg hover:bg-surface-2',
    ghost: 'text-fg hover:bg-surface-2',
    danger: 'bg-owe text-white hover:brightness-110'
};

const sizes: Record<Size, string> = {
    sm: 'h-8 px-3 text-sm gap-1.5 rounded-lg',
    md: 'h-10 px-4 text-sm gap-2 rounded-xl',
    lg: 'h-12 px-5 text-base gap-2 rounded-xl',
    icon: 'h-10 w-10 rounded-xl'
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: Variant;
    size?: Size;
    loading?: boolean;
    block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
    { variant = 'primary', size = 'md', loading, block, className, children, disabled, type = 'button', ...rest },
    ref
) {
    return (
        <button
            ref={ref}
            type={type}
            disabled={disabled || loading}
            className={clsx(
                'inline-flex shrink-0 items-center justify-center font-medium transition select-none disabled:pointer-events-none disabled:opacity-50',
                variants[variant],
                sizes[size],
                block && 'w-full',
                className
            )}
            {...rest}
        >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {children}
        </button>
    );
});
