import { clsx } from 'clsx';
import { ChevronRight, Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { ListSkeleton } from '../components/ui/misc';
import { colorFor } from '../lib/colors';
import { money } from '../lib/format';
import { useSummary } from '../lib/queries';

/** "Add expense" from outside a group: pick the group, then open its expense form. */
export function AddExpenseDialog({ open, onOpenChange, onCreateGroup }: { open: boolean; onOpenChange: (o: boolean) => void; onCreateGroup: () => void }) {
    const { data, isLoading } = useSummary();
    const navigate = useNavigate();
    const groups = data?.groups.filter((g) => !g.archived) ?? [];

    return (
        <Dialog open={open} onOpenChange={onOpenChange} title="Add expense" description="Which group is it for?">
            {isLoading ? (
                <ListSkeleton rows={3} />
            ) : groups.length === 0 ? (
                <div className="py-6 text-center">
                    <p className="text-sm text-muted">You need a group first.</p>
                    <Button className="mt-4" onClick={onCreateGroup}>
                        <Plus className="h-4 w-4" /> Create a group
                    </Button>
                </div>
            ) : (
                <ul className="-mx-2 space-y-1 pt-1">
                    {groups.map((g) => (
                        <li key={g.id}>
                            <button
                                onClick={() => {
                                    onOpenChange(false);
                                    void navigate(`/groups/${g.id}/expenses/new`);
                                }}
                                className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-surface-2"
                            >
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-display text-sm font-bold text-[#0b0d12]" style={{ background: colorFor(g.id) }}>
                                    {g.name.trim()[0]?.toUpperCase()}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{g.name}</span>
                                    <span className="block text-xs text-muted">
                                        {g.memberCount} people ·{' '}
                                        <span className={clsx(g.myBalance > 0 ? 'text-owed' : g.myBalance < 0 ? 'text-owe' : '')}>
                                            {g.myBalance === 0 ? 'settled' : g.myBalance > 0 ? `you get ${money(g.myBalance, g.currency)}` : `you owe ${money(g.myBalance, g.currency)}`}
                                        </span>
                                    </span>
                                </span>
                                <ChevronRight className="h-4 w-4 text-subtle" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </Dialog>
    );
}
