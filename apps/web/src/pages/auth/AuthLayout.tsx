import { Check } from 'lucide-react';
import { Link, Outlet } from 'react-router';
import { Logo, LogoMark } from '../../components/AppShell';
import { isNative } from '../../lib/platform';

const points = ['Equal, exact, percentage or shares splits, accurate to the paisa', 'Fewest payments to settle a group, paid straight over UPI', 'Updates live on the web and the Windows app'];

export function AuthLayout() {
    const home = isNative() ? '/login' : '/welcome';
    return (
        <div className="grid min-h-dvh bg-bg lg:grid-cols-[1.05fr_1fr]">
            <div className="relative hidden overflow-hidden bg-linear-150 from-brand to-brand-deep lg:block">
                <div aria-hidden className="absolute -top-20 -left-16 h-80 w-80 rounded-full bg-white/15 blur-3xl will-change-transform [animation:drift_18s_ease-in-out_infinite_alternate]" />
                <div aria-hidden className="absolute right-0 bottom-0 h-96 w-96 rounded-full bg-black/20 blur-3xl will-change-transform [animation:drift_22s_ease-in-out_infinite_alternate-reverse]" />
                <div className="relative flex h-full flex-col justify-between p-12 text-brand-fg">
                    <Link to={home} className="w-fit">
                        <span className="inline-flex items-center gap-2 font-display text-lg font-bold">
                            <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-[#0b0d12] shadow-lg shadow-black/20">
                                <LogoMark className="h-6 w-6" left="#8E7DFF" right="#5EE0B5" />
                            </span>
                            FairShare
                        </span>
                    </Link>
                    <div className="rise">
                        <p className="max-w-md font-display text-4xl leading-tight font-bold">Split trips, rent and dinners without the awkward maths.</p>
                        <ul className="stagger mt-8 space-y-3 opacity-90">
                            {points.map((p) => (
                                <li key={p} className="flex items-start gap-3">
                                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20">
                                        <Check className="h-3 w-3" strokeWidth={3} />
                                    </span>
                                    {p}
                                </li>
                            ))}
                        </ul>
                    </div>
                    <p className="text-sm opacity-70">Free and open. Your data stays yours.</p>
                </div>
            </div>
            <div className="flex flex-col items-center justify-center px-5 py-10">
                <div className="rise w-full max-w-sm">
                    <Link to={home} className="mb-8 inline-block lg:hidden">
                        <Logo className="text-lg" />
                    </Link>
                    <Outlet />
                </div>
            </div>
        </div>
    );
}
