import type { ReactNode } from 'react';
import { BellRing, MapPinned, ShieldCheck } from 'lucide-react';
import { BusIllustration } from '@/components/common/BusIllustration';
import { Logo } from '@/components/common/Logo';
import { useConfig } from '@/contexts/ConfigContext';

const FEATURES = [
  { icon: MapPinned, title: 'Live bus tracking', text: 'Follow the bus on the map with accurate arrival times.' },
  { icon: BellRing, title: 'Instant notifications', text: 'Know when the bus is near, and when your child boards.' },
  { icon: ShieldCheck, title: 'Private & secure', text: 'Only you can see your children and their bus.' },
];

export function AuthLayout({ children }: { children: ReactNode }) {
  const config = useConfig();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-navy px-12 py-10 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -top-40 -right-32 size-[30rem] rounded-full bg-sky/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-24 size-[28rem] rounded-full bg-sun/15 blur-3xl" />
        <Logo inverted />
        <div className="relative mt-12 max-w-lg">
          <h1 className="text-4xl leading-[1.1] font-extrabold tracking-tight">
            Know where the school bus is, <span className="text-sun">every minute.</span>
          </h1>
          <p className="mt-4 text-base text-white/70">
            Real-time tracking and notifications for the families, drivers and staff of {config.schoolName}.
          </p>
        </div>
        <div className="relative mt-auto">
          <BusIllustration className="mx-auto max-w-xl" />
          <div className="mt-6 grid grid-cols-3 gap-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl bg-white/5 p-4 ring-1 ring-white/10">
                <f.icon className="size-5 text-sun" />
                <p className="mt-2 text-sm font-bold">{f.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-white/60">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col">
        <div className="relative overflow-hidden bg-navy px-6 pt-6 pb-2 lg:hidden">
          <Logo inverted />
          <BusIllustration className="mx-auto -mb-6 max-w-sm" />
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-md animate-slide-up">{children}</div>
        </div>
        <p className="pb-6 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} SchoolBus Connect · {config.schoolName}
        </p>
      </section>
    </div>
  );
}
