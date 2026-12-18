import type { IconName } from './icons';
import { Icon } from './icons';
import { id as copy, t } from '../i18n/id';

interface StepHeaderProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  eyebrowIcon?: IconName;
  backLabel?: string;
  onBack?: () => void;
}

export function StepHeader({ eyebrow, title, subtitle, eyebrowIcon = 'sparkles', backLabel, onBack }: StepHeaderProps) {
  return (
    <header className="mb-5 sm:mb-7">
      {onBack && (
        <div className="mb-4">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            <Icon name="chevronLeft" className="h-4 w-4" weight={2.6} />
            {backLabel ?? t(copy.common.back)}
          </button>
        </div>
      )}
      <div className="mx-auto max-w-2xl text-center">
        <span className="eyebrow">
          <Icon name={eyebrowIcon} className="h-3.5 w-3.5" />
          {eyebrow}
        </span>
        <h1 id="step-title" className="section-title mt-3">
          {title}
        </h1>
        <p className="section-subtitle mx-auto mt-2.5 text-balance">{subtitle}</p>
      </div>
    </header>
  );
}
