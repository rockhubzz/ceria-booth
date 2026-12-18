import { id as copy } from '../../i18n/id';
import { Icon, type IconName } from '../icons';
import { StepHeader } from '../StepHeader';

interface WelcomeStepProps {
  onStart: () => void;
}

const HIGHLIGHTS: { icon: IconName; tile: string; title: string; text: string; step: string }[] = [
  {
    icon: 'camera',
    tile: 'bg-coral text-white',
    step: '1',
    title: copy.welcome.highlights.capture.title,
    text: copy.welcome.highlights.capture.text,
  },
  {
    icon: 'sparkles',
    tile: 'bg-sun text-ink',
    step: '2',
    title: copy.welcome.highlights.filter.title,
    text: copy.welcome.highlights.filter.text,
  },
  {
    icon: 'download',
    tile: 'bg-teal text-white',
    step: '3',
    title: copy.welcome.highlights.download.title,
    text: copy.welcome.highlights.download.text,
  },
];

export function WelcomeStep({ onStart }: WelcomeStepProps) {
  return (
    <section aria-labelledby="step-title">
      <StepHeader
        eyebrow={copy.welcome.eyebrow}
        eyebrowIcon="sparkles"
        title={copy.welcome.title}
        subtitle={copy.welcome.subtitle}
      />

      <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="order-first lg:order-last">
          <div className="card relative overflow-hidden bg-coral p-5 text-white sm:p-7">
            <span
              className="pointer-events-none absolute -right-9 -top-9 h-36 w-36 rounded-full border-2 border-ink bg-sun"
              aria-hidden="true"
            />
            <span
              className="pointer-events-none absolute -left-8 -top-8 h-28 w-28 rotate-12 rounded-[2rem] border-2 border-ink bg-blush"
              aria-hidden="true"
            />
            <div className="relative">
              <span className="inline-flex h-14 w-14 -rotate-3 items-center justify-center rounded-2xl border-2 border-ink bg-white text-coral shadow-pop-sm">
                <Icon name="camera" className="h-7 w-7" weight={2.3} />
              </span>
              <h2 className="mt-4 font-display text-2xl font-semibold leading-tight sm:text-3xl">
                {copy.welcome.ctaTitle}
              </h2>
              <p className="mt-2 max-w-md text-sm font-medium leading-relaxed text-white/95 sm:text-base">
                {copy.welcome.ctaText}
              </p>
              <button
                type="button"
                className="btn btn-sun btn-lg mt-5 w-full text-lg sm:w-auto"
                onClick={onStart}
              >
                {copy.welcome.start}
                <Icon name="chevronRight" className="h-5 w-5" weight={2.6} />
              </button>
              <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-white/95">
                <Icon name="shield" className="h-4 w-4 flex-none" />
                {copy.welcome.ctaNote}
              </p>
            </div>
          </div>
        </div>

        <div>
          <h2 className="mb-3 text-center font-display text-lg font-semibold sm:text-left sm:text-xl">
            {copy.welcome.highlightsTitle}
          </h2>
          <ol className="flex flex-col gap-3">
            {HIGHLIGHTS.map((item) => (
              <li
                key={item.step}
                className="flex items-start gap-3 rounded-[1.5rem] border-2 border-ink/15 bg-white/90 p-3.5 shadow-pop-sm sm:gap-4 sm:p-4"
              >
                <span
                  className={`flex h-12 w-12 flex-none items-center justify-center rounded-2xl border-2 border-ink shadow-[2px_2px_0_#202433] ${item.tile}`}
                >
                  <Icon name={item.icon} className="h-6 w-6" weight={2.2} />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-coral-dark">
                    {item.step}
                  </p>
                  <h3 className="font-display text-base font-semibold leading-tight sm:text-lg">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-soft sm:text-sm">{item.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
