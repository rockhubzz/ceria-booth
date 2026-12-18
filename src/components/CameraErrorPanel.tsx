import { id as copy } from '../i18n/id';
import type { CameraErrorKind } from '../types';
import { Icon, type IconName } from './icons';

const ERROR_ICON: Record<CameraErrorKind, IconName> = {
  insecure: 'lock',
  'in-app': 'phone',
  unsupported: 'alert',
  'permission-denied': 'cameraOff',
  'no-camera': 'cameraOff',
  'camera-busy': 'cameraOff',
  unknown: 'alert',
};

const ERROR_TONE: Record<CameraErrorKind, string> = {
  insecure: 'bg-sun-soft',
  'in-app': 'bg-sky/50',
  unsupported: 'bg-blush',
  'permission-denied': 'bg-blush',
  'no-camera': 'bg-blush',
  'camera-busy': 'bg-sun-soft',
  unknown: 'bg-blush',
};

interface CameraErrorPanelProps {
  kind: CameraErrorKind;
  /** Optional more specific message shown instead of the default one. */
  detail?: string;
  onRetry?: () => void;
  onBack?: () => void;
  backLabel?: string;
  retrying?: boolean;
}

export function CameraErrorPanel({
  kind,
  detail,
  onRetry,
  onBack,
  backLabel,
  retrying = false,
}: CameraErrorPanelProps) {
  const error = copy.cameraErrors[kind];
  const icon = ERROR_ICON[kind];
  const tone = ERROR_TONE[kind];

  return (
    <div className="card mx-auto w-full max-w-xl overflow-hidden">
      <div className={`border-b-2 border-ink px-5 py-6 text-center sm:px-8 sm:py-7 ${tone}`}>
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-ink bg-white text-ink shadow-pop-sm">
          <Icon name={icon} className="h-8 w-8" />
        </span>
        <h2 className="mt-4 font-display text-2xl font-semibold leading-tight sm:text-3xl">{error.title}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink/80 sm:text-base">
          {detail ?? error.message}
        </p>
      </div>

      <div className="px-5 py-5 sm:px-8 sm:py-6">
        <h3 className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-coral-dark">
          {copy.cameraErrorPanel.helpTitle}
        </h3>
        <ol className="mt-3 space-y-2.5">
          {error.steps.map((step, index) => (
            <li key={step} className="flex items-start gap-3 text-sm leading-relaxed text-ink">
              <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full border-2 border-ink bg-sun font-display text-xs font-semibold">
                {index + 1}
              </span>
              <span className="pt-0.5">{step}</span>
            </li>
          ))}
        </ol>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          {onRetry && (
            <button type="button" className="btn btn-primary btn-lg flex-1" onClick={onRetry} disabled={retrying}>
              {retrying ? <span className="spinner" aria-hidden="true" /> : <Icon name="retake" className="h-5 w-5" />}
              {retrying ? copy.cameraErrorPanel.checking : copy.cameraErrorPanel.retry}
            </button>
          )}
          {onBack && (
            <button type="button" className="btn btn-secondary btn-lg sm:flex-none" onClick={onBack}>
              <Icon name="chevronLeft" className="h-5 w-5" />
              {backLabel ?? copy.cameraErrorPanel.back}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
