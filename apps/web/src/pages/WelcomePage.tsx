import { ArrowRight, BarChart3, Moon, Receipt, Smartphone, Sun, Users, Wallet, Zap } from 'lucide-react';
import { Link } from 'react-router';
import { Logo } from '../components/AppShell';
import { useThemeToggle } from '../lib/theme';

const features = [
    { icon: Receipt, title: 'Any kind of split', text: 'Equal, exact amounts, percentages or shares, accurate to the paisa.' },
    { icon: Zap, title: 'Fewest payments', text: 'Debts are simplified so a group settles in as few transfers as possible.' },
    { icon: Wallet, title: 'Pay over UPI', text: 'Open your UPI app with the amount filled in, then mark it paid.' },
    { icon: BarChart3, title: 'See where it goes', text: 'Category breakdowns, monthly trends and a live graph of who owes whom.' },
    { icon: Users, title: 'Invite anyone', text: 'Add people by email, phone or a link, even before they sign up.' },
    { icon: Smartphone, title: 'Everywhere, live', text: 'The web and the Windows app stay in sync as changes happen.' }
];

const steps = [
    { n: '1', title: 'Make a group', text: 'A trip, your flat or Friday dinners.' },
    { n: '2', title: 'Add expenses', text: 'Who paid, and how to split it.' },
    { n: '3', title: 'Settle up', text: 'FairShare tells everyone exactly what to pay.' }
];

const demo = [
    { name: 'Aarav', text: 'paid ₹2,400 for dinner', tone: 'owed' },
    { name: 'Meera', text: 'owes you ₹600', tone: 'owed' },
    { name: 'Kabir', text: 'you owe ₹350', tone: 'owe' }
] as const;

export default function WelcomePage() {
    const { dark, toggle } = useThemeToggle();
    return (
        <div className="min-h-dvh overflow-x-hidden bg-bg text-fg">
            <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
                <Logo className="text-lg" />
                <nav className="flex items-center gap-2">
                    <button onClick={toggle} aria-label={dark ? 'Use light theme' : 'Use dark theme'} className="flex h-10 w-10 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-fg">
                        {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                    </button>
                    <Link to="/login" className="hidden h-10 items-center rounded-full px-4 text-sm font-semibold hover:bg-surface-2 sm:inline-flex">
                        Sign in
                    </Link>
                    <Link to="/register" className="inline-flex h-10 items-center rounded-full bg-brand px-4 text-sm font-bold text-brand-fg transition hover:brightness-110">
                        Get started
                    </Link>
                </nav>
            </header>

            <section className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pt-10 pb-20 lg:grid-cols-2 lg:pt-16">
                <div aria-hidden className="pointer-events-none absolute -top-10 left-0 h-72 w-72 rounded-full bg-brand/25 blur-3xl will-change-transform [animation:drift_16s_ease-in-out_infinite_alternate]" />
                <div aria-hidden className="pointer-events-none absolute right-10 bottom-0 h-64 w-64 rounded-full bg-brand-deep/20 blur-3xl will-change-transform [animation:drift_20s_ease-in-out_infinite_alternate-reverse]" />
                <div className="relative rise">
                    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-muted">
                        <span className="h-2 w-2 rounded-full bg-brand" /> Free, open and ad-free
                    </span>
                    <h1 className="mt-5 font-display text-4xl leading-[1.1] font-extrabold tracking-tight md:text-6xl">
                        Split costs, <span className="text-brand">not friendships.</span>
                    </h1>
                    <p className="mt-5 max-w-lg text-lg text-muted">Trips, rent and dinners, tracked together. FairShare does the maths and tells everyone exactly who pays whom.</p>
                    <div className="mt-8 flex flex-wrap gap-3">
                        <Link to="/register" className="inline-flex h-12 items-center gap-2 rounded-full bg-brand px-6 font-bold text-brand-fg transition hover:brightness-110">
                            Create a free account <ArrowRight className="h-4 w-4" />
                        </Link>
                        <Link to="/login" className="inline-flex h-12 items-center rounded-full border border-border px-6 font-semibold transition hover:border-brand">
                            I have an account
                        </Link>
                    </div>
                </div>

                <div className="relative mx-auto w-full max-w-sm will-change-transform [animation:bob_6s_ease-in-out_infinite]" aria-hidden>
                    <div className="pop-in rounded-3xl bg-linear-135 from-brand to-brand-deep p-6 text-brand-fg shadow-2xl shadow-brand/30">
                        <p className="text-sm opacity-85">Goa trip · overall you get back</p>
                        <p className="mt-1 font-display text-4xl font-extrabold">₹4,250</p>
                        <div className="grow-x mt-4 flex h-2.5 overflow-hidden rounded-full bg-white/20" style={{ animationDelay: '0.4s' }}>
                            <span className="bg-owed" style={{ flex: 7 }} />
                            <span className="bg-owe" style={{ flex: 2 }} />
                        </div>
                    </div>
                    <ul className="stagger -mt-4 ml-6 space-y-2 rounded-2xl border border-border bg-surface p-4 shadow-xl">
                        {demo.map((d) => (
                            <li key={d.name} className="flex items-center gap-3 text-sm">
                                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft font-bold text-brand-ink">{d.name[0]}</span>
                                <span className="flex-1">
                                    <b>{d.name}</b> <span className={d.tone === 'owed' ? 'text-owed' : 'text-owe'}>{d.text}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            <section className="border-y border-border bg-surface/60 py-4">
                <div className="overflow-hidden">
                    <div className="flex w-max gap-10 text-sm font-semibold text-muted will-change-transform [animation:marquee_30s_linear_infinite]">
                        {[0, 1].map((k) => (
                            <div key={k} className="flex gap-10" aria-hidden={k === 1}>
                                {['Weekend trips', 'Shared flats', 'Office lunches', 'Festival budgets', 'Road trips', 'Couples', 'Hostel rooms', 'Wedding gifts'].map((t) => (
                                    <span key={t} className="flex items-center gap-10">
                                        {t} <span className="h-1.5 w-1.5 rounded-full bg-brand" />
                                    </span>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <section className="mx-auto max-w-6xl px-5 py-20">
                <h2 className="text-center font-display text-3xl font-bold">Everything a shared wallet needs</h2>
                <div className="stagger mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {features.map((f) => (
                        <div key={f.title} className="lift rounded-2xl border border-border bg-surface p-6">
                            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
                                <f.icon className="h-5 w-5" />
                            </span>
                            <h3 className="mt-4 font-semibold">{f.title}</h3>
                            <p className="mt-1.5 text-sm text-muted">{f.text}</p>
                        </div>
                    ))}
                </div>
            </section>

            <section className="mx-auto max-w-6xl px-5 pb-20">
                <div className="grid gap-4 md:grid-cols-3">
                    {steps.map((s) => (
                        <div key={s.n} className="rounded-2xl border border-border p-6">
                            <span className="font-display text-4xl font-extrabold text-brand">{s.n}</span>
                            <h3 className="mt-2 font-semibold">{s.title}</h3>
                            <p className="mt-1 text-sm text-muted">{s.text}</p>
                        </div>
                    ))}
                </div>
                <div className="mt-12 rounded-3xl bg-linear-135 from-brand to-brand-deep px-6 py-12 text-center text-brand-fg">
                    <h2 className="font-display text-3xl font-bold">Ready to stop doing the maths?</h2>
                    <p className="mt-2 opacity-85">It takes less than a minute to set up your first group.</p>
                    <Link to="/register" className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-brand-fg px-6 font-bold text-brand transition hover:brightness-110">
                        Get started free <ArrowRight className="h-4 w-4" />
                    </Link>
                </div>
            </section>

            <footer className="border-t border-border py-8 text-center text-sm text-muted">FairShare · Split fairly, settle simply.</footer>
        </div>
    );
}
