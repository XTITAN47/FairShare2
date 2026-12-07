import { History } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, Empty, ListSkeleton } from '../components/ui/misc';
import { ActivityItem } from '../features/ActivityItem';
import { useActivity } from '../lib/queries';

export default function ActivityPage() {
    const q = useActivity();
    const items = q.data?.pages.flatMap((p) => p.items) ?? [];

    return (
        <div className="animate-in">
            <h1 className="mb-4 text-2xl font-semibold tracking-tight">Activity</h1>
            <Card className="px-4">
                {q.isLoading ? (
                    <div className="py-4">
                        <ListSkeleton rows={6} />
                    </div>
                ) : items.length === 0 ? (
                    <Empty icon={<History className="h-6 w-6" />} title="No activity yet">
                        Everything that happens in your groups shows up here.
                    </Empty>
                ) : (
                    <ul className="divide-y divide-border">
                        {items.map((a) => (
                            <ActivityItem key={a.id} activity={a} showGroup />
                        ))}
                    </ul>
                )}
            </Card>
            {q.hasNextPage && (
                <Button variant="ghost" block className="mt-3" onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
                    Load more
                </Button>
            )}
        </div>
    );
}
