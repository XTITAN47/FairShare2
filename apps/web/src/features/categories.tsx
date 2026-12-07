import { BookOpen, Car, Film, HeartPulse, Home, Lightbulb, Package, Plane, ShoppingBag, ShoppingCart, Utensils, type LucideIcon } from 'lucide-react';

export const CATEGORIES: Record<string, { label: string; icon: LucideIcon; tint: string }> = {
    FOOD: { label: 'Food & drinks', icon: Utensils, tint: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
    GROCERIES: { label: 'Groceries', icon: ShoppingCart, tint: 'bg-lime-500/15 text-lime-700 dark:text-lime-400' },
    TRANSPORT: { label: 'Transport', icon: Car, tint: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
    TRAVEL: { label: 'Travel & stay', icon: Plane, tint: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' },
    HOUSING: { label: 'Rent & home', icon: Home, tint: 'bg-teal-500/15 text-teal-700 dark:text-teal-400' },
    UTILITIES: { label: 'Bills & utilities', icon: Lightbulb, tint: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-400' },
    ENTERTAINMENT: { label: 'Fun', icon: Film, tint: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400' },
    SHOPPING: { label: 'Shopping', icon: ShoppingBag, tint: 'bg-pink-500/15 text-pink-600 dark:text-pink-400' },
    HEALTH: { label: 'Health', icon: HeartPulse, tint: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
    EDUCATION: { label: 'Education', icon: BookOpen, tint: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
    OTHER: { label: 'Other', icon: Package, tint: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' }
};

export function CategoryIcon({ category, className = 'h-10 w-10' }: { category: string; className?: string }) {
    const c = CATEGORIES[category] ?? CATEGORIES.OTHER!;
    return (
        <span className={`flex shrink-0 items-center justify-center rounded-xl ${c.tint} ${className}`} title={c.label}>
            <c.icon className="h-5 w-5" />
        </span>
    );
}
