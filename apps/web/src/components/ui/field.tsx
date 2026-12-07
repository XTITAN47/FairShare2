import { clsx } from 'clsx';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const control =
    'w-full rounded-xl border border-border bg-surface px-3.5 text-fg placeholder:text-subtle transition focus:border-brand focus:outline-none focus:ring-3 focus:ring-brand/15 disabled:opacity-60 aria-[invalid=true]:border-owe';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={clsx(control, 'h-11', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
    return <select ref={ref} className={clsx(control, 'h-11 pr-8', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={clsx(control, 'min-h-20 py-2.5', className)} {...rest} />;
});

/** Label + control + hint/error, wired up for screen readers. */
export function Field({
    label,
    hint,
    error,
    children,
    className
}: {
    label: ReactNode;
    hint?: ReactNode;
    error?: string | null;
    children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
    className?: string;
}) {
    const id = useId();
    const describedBy = error || hint ? `${id}-msg` : undefined;
    return (
        <div className={clsx('flex flex-col gap-1.5', className)}>
            <label htmlFor={id} className="text-sm font-medium text-fg">
                {label}
            </label>
            {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
            {(error || hint) && (
                <p id={describedBy} className={clsx('text-xs', error ? 'text-owe' : 'text-muted')}>
                    {error || hint}
                </p>
            )}
        </div>
    );
}

export function FormError({ message }: { message?: string | null }) {
    if (!message) return null;
    return (
        <p role="alert" className="rounded-xl bg-owe-soft px-3.5 py-2.5 text-sm text-owe">
            {message}
        </p>
    );
}
