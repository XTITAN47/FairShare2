import { Outlet } from 'react-router';
import { Logo } from '../../components/AppShell';

export function AuthLayout() {
    return (
        <div className="grid min-h-dvh lg:grid-cols-2">
            <div className="relative hidden overflow-hidden bg-brand lg:block">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgb(255_255_255/0.18),transparent_45%),radial-gradient(circle_at_80%_80%,rgb(0_0_0/0.2),transparent_50%)]" />
                <div className="relative flex h-full flex-col justify-between p-12 text-white">
                    <span className="inline-flex items-center gap-2 text-lg font-semibold">
                        <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg ring-2 ring-white/30" /> FairShare
                    </span>
                    <div>
                        <p className="max-w-md text-4xl leading-tight font-semibold">Split trips, rent and dinners without the awkward maths.</p>
                        <ul className="mt-8 space-y-3 text-white/85">
                            <li>• Equal, exact, percentage or shares splits, accurate to the paisa</li>
                            <li>• Fewest payments to settle a group, paid straight over UPI</li>
                            <li>• Updates live on your phone, laptop and the web</li>
                        </ul>
                    </div>
                    <p className="text-sm text-white/60">Free and open. Your data stays yours.</p>
                </div>
            </div>
            <div className="flex flex-col items-center justify-center px-5 py-10">
                <div className="w-full max-w-sm">
                    <Logo className="mb-8 text-lg lg:hidden" />
                    <Outlet />
                </div>
            </div>
        </div>
    );
}
