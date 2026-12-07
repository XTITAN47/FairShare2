import * as D from '@radix-ui/react-dialog';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Bottom sheet on phones, centred dialog on wider screens. Built on Radix for focus
 * trapping, Escape and screen-reader semantics.
 */
export function Dialog({
    open,
    onOpenChange,
    title,
    description,
    children,
    footer,
    wide
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: ReactNode;
    description?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    wide?: boolean;
}) {
    return (
        <D.Root open={open} onOpenChange={onOpenChange}>
            <D.Portal>
                <D.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] animate-in" />
                <D.Content
                    className={clsx(
                        'fixed z-50 flex max-h-[92dvh] w-full flex-col bg-surface shadow-pop animate-up focus:outline-none',
                        'inset-x-0 bottom-0 rounded-t-3xl pb-safe',
                        'sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-0',
                        wide ? 'sm:max-w-2xl' : 'sm:max-w-md'
                    )}
                >
                    <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border sm:hidden" aria-hidden />
                    <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-2">
                        <div>
                            <D.Title className="text-lg font-semibold">{title}</D.Title>
                            {description ? <D.Description className="mt-0.5 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
                        </div>
                        <D.Close className="-mr-2 rounded-lg p-2 text-muted hover:bg-surface-2" aria-label="Close">
                            <X className="h-5 w-5" />
                        </D.Close>
                    </div>
                    <div className="overflow-y-auto px-5 pb-5">{children}</div>
                    {footer && <div className="flex gap-2 border-t border-border px-5 py-3">{footer}</div>}
                </D.Content>
            </D.Portal>
        </D.Root>
    );
}
