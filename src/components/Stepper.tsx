import { id as copy, t } from '../i18n/id';
import { STEP_ORDER, type WizardStepId } from '../types';
import { Icon } from './icons';

interface StepperProps {
  current: WizardStepId;
}

export function Stepper({ current }: StepperProps) {
  const currentIndex = STEP_ORDER.indexOf(current);
  const total = STEP_ORDER.length;

  return (
    <nav aria-label={copy.stepper.ariaLabel} className="mt-4 sm:mt-5">
      <p className="sr-only" aria-live="polite">
        {t(copy.stepper.stepOf, { current: currentIndex + 1, total })}
      </p>
      <ol className="flex items-start justify-between gap-1">
        {STEP_ORDER.map((step, index) => {
          const isDone = index < currentIndex;
          const isCurrent = index === currentIndex;
          return (
            <li key={step} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
              <div className="flex w-full items-center">
                <span
                  aria-hidden="true"
                  className={`h-[3px] flex-1 rounded-full transition-colors ${
                    index === 0 ? 'opacity-0' : isDone || isCurrent ? 'bg-ink' : 'bg-ink/15'
                  }`}
                />
                <span
                  aria-current={isCurrent ? 'step' : undefined}
                  aria-label={`${t(copy.steps[step])}${isCurrent ? `, ${copy.stepper.current}` : isDone ? `, ${copy.stepper.done}` : ''}`}
                  className={`flex h-8 w-8 flex-none items-center justify-center rounded-full border-2 font-display text-sm font-semibold transition-all sm:h-9 sm:w-9 sm:text-base ${
                    isCurrent
                      ? 'scale-110 border-ink bg-coral text-white shadow-pop-sm'
                      : isDone
                        ? 'border-ink bg-teal text-white'
                        : 'border-ink/20 bg-white/70 text-ink/45'
                  }`}
                >
                  {isDone ? <Icon name="check" className="h-4 w-4" weight={3} /> : index + 1}
                </span>
                <span
                  aria-hidden="true"
                  className={`h-[3px] flex-1 rounded-full transition-colors ${
                    index === total - 1 ? 'opacity-0' : isDone ? 'bg-ink' : 'bg-ink/15'
                  }`}
                />
              </div>
              <span
                className={`truncate text-[11px] font-bold leading-none sm:text-xs ${
                  isCurrent ? 'text-ink' : isDone ? 'text-ink/75' : 'text-ink/40'
                }`}
              >
                {t(copy.steps[step])}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
