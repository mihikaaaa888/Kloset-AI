import { type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'

interface OnboardingLayoutProps {
  step: number
  totalSteps: number
  onBack?: () => void
  /** When set, a "Skip for now" link replaces the step counter and finishes the survey. */
  onSkip?: () => void
  children: ReactNode
}

export function OnboardingLayout({ step, totalSteps, onBack, onSkip, children }: OnboardingLayoutProps) {
  return (
    <div className="min-h-screen bg-warm-cream flex flex-col">
      <header className="fixed top-0 left-0 right-0 z-50 bg-warm-cream/95 backdrop-blur-sm">
        <div
          className="h-0.5 bg-text-primary/10"
          role="progressbar"
          aria-label="Survey progress"
          aria-valuemin={1}
          aria-valuemax={totalSteps}
          aria-valuenow={step}
        >
          <div
            className="h-full bg-butter-yellow transition-[width] duration-500 ease-out"
            style={{ width: `${(step / totalSteps) * 100}%` }}
          />
        </div>
        <div className="grid grid-cols-3 items-center px-6 py-4 max-w-2xl mx-auto w-full">
          <div>
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-2 text-text-muted hover:text-text-primary text-sm font-medium transition-colors"
              >
                <ArrowLeft size={16} />
                Back
              </button>
            )}
          </div>
          <span className="font-brand text-base text-text-primary text-center">Kloset</span>
          <div className="text-right">
            {onSkip ? (
              <button onClick={onSkip} className="text-sm font-medium text-text-muted hover:text-text-primary transition-colors">
                Skip for now
              </button>
            ) : (
              <span className="text-xs text-text-muted tabular-nums">{step} of {totalSteps}</span>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center pt-24 pb-16 px-6">
        <div className="w-full max-w-2xl">{children}</div>
      </main>
    </div>
  )
}
