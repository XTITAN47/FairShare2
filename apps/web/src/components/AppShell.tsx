import { clsx } from 'clsx';
import { Activity, Bell, Home, Plus, User } from 'lucide-react';
import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useMe } from '../lib/auth';
import { useLiveUpdates } from '../lib/live';
import { useNotifications } from '../lib/queries';
import { CreateGroupDialog } from '../features/CreateGroupDialog';
import { NotificationsPanel } from '../features/NotificationsPanel';
import { OfflineBanner } from './OfflineBanner';
import { Avatar } from './ui/misc';

const nav = [
    { to: '/', label: 'Home', icon: Home, end: true },
    { to: '/activity', label: 'Activity', icon: Activity },
    { to: '/profile', label: 'Profile', icon: User }
];

export function Logo({ className }: { className?: string }) {
    return (
        <span className={clsx('inline-flex items-center gap-2 font-semibold tracking-tight', className)}>
            <img src="/icon.svg" alt="" className="h-7 w-7" />
            FairShare
        </span>
    );
}

export function AppShell() {
    const me = useMe();
    useLiveUpdates(me.id);
    const [creating, setCreating] = useState(false);
    const [notesOpen, setNotesOpen] = useState(false);
    const unread = useNotifications().data?.unread ?? 0;
    const { pathname } = useLocation();
    const inGroup = pathname.startsWith('/groups/');

    return (
        <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
            {/* Sidebar: tablets, desktop and the Windows app */}
            <aside className="sticky top-0 hidden h-dvh flex-col border-r border-border bg-surface px-3 py-4 md:flex">
                <div className="flex items-center justify-between px-2 pb-5">
                    <Logo />
                    <button onClick={() => setNotesOpen(true)} className="relative rounded-lg p-2 text-muted hover:bg-surface-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
                        <Bell className="h-5 w-5" />
                        {unread > 0 && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-owe" />}
                    </button>
                </div>
                <nav className="flex flex-col gap-1" aria-label="Main">
                    {nav.map((n) => (
                        <NavLink
                            key={n.to}
                            to={n.to}
                            end={n.end}
                            className={({ isActive }) =>
                                clsx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition', isActive ? 'bg-brand-soft text-brand-ink' : 'text-muted hover:bg-surface-2 hover:text-fg')
                            }
                        >
                            <n.icon className="h-5 w-5" />
                            {n.label}
                        </NavLink>
                    ))}
                </nav>
                <button onClick={() => setCreating(true)} className="mt-4 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-brand hover:bg-brand-soft">
                    <Plus className="h-5 w-5" /> New group
                </button>
                <div className="mt-auto flex items-center gap-3 rounded-xl px-2 py-2">
                    <Avatar name={me.name} src={me.avatarUrl} size="sm" />
                    <div className="min-w-0 text-sm">
                        <p className="truncate font-medium">{me.name}</p>
                        <p className="truncate text-xs text-muted">{me.email ?? me.phone}</p>
                    </div>
                </div>
            </aside>

            <div className="flex min-h-dvh min-w-0 flex-col">
                {/* Top bar on phones (group pages draw their own) */}
                {!inGroup && (
                    <header className="pt-safe sticky top-0 z-20 flex items-center justify-between border-b border-border bg-bg/85 px-4 py-3 backdrop-blur md:hidden">
                        <Logo />
                        <button onClick={() => setNotesOpen(true)} className="relative rounded-lg p-2 text-muted" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
                            <Bell className="h-5 w-5" />
                            {unread > 0 && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-owe" />}
                        </button>
                    </header>
                )}

                <OfflineBanner />
                <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-28 md:px-8 md:pt-8 md:pb-12">
                    <Outlet context={{ openCreateGroup: () => setCreating(true) }} />
                </main>

                {/* Bottom tabs on phones */}
                <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-border bg-surface/95 backdrop-blur md:hidden" aria-label="Main">
                    {nav.map((n) => (
                        <NavLink
                            key={n.to}
                            to={n.to}
                            end={n.end}
                            className={({ isActive }) => clsx('flex flex-col items-center gap-0.5 pt-2 text-[11px] font-medium', isActive ? 'text-brand' : 'text-subtle')}
                        >
                            <n.icon className="h-6 w-6" />
                            {n.label}
                        </NavLink>
                    ))}
                </nav>
            </div>

            <CreateGroupDialog open={creating} onOpenChange={setCreating} />
            <NotificationsPanel open={notesOpen} onOpenChange={setNotesOpen} />
        </div>
    );
}

export interface ShellContext {
    openCreateGroup: () => void;
}
