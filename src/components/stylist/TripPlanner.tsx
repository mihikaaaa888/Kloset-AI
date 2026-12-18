import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Luggage, Minus, Plus, RefreshCw, ShoppingBag } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { useItemImage } from '@/hooks/useItemImage'
import { DESTINATIONS, EXTRAS, MAX_DAYS, MIN_DAYS, planTrip, type TripDestination, type TripExtra, type TripPlan } from '@/lib/tripPlanner'
import type { RecommendationFeedback } from '@/lib/recommendationFeedback'
import type { WeatherCondition } from '@/lib/stylist'
import type { ClothingCategory, ClothingItem, UserProfile } from '@/types'

// Pack for a trip: where, how long, anything special → a capsule from the
// person's own Kloset, a look for each day, and what's missing.

const WEATHER: Array<{ value: WeatherCondition; label: string }> = [
  { value: 'hot', label: 'Hot' },
  { value: 'warm', label: 'Warm' },
  { value: 'cool', label: 'Cool' },
  { value: 'cold', label: 'Cold' },
  { value: 'rainy', label: 'Rainy' },
]

const CATEGORY_LABEL: Record<ClothingCategory, string> = {
  tops: 'Tops',
  dresses: 'Dresses',
  bottoms: 'Bottoms',
  outerwear: 'Layers',
  shoes: 'Shoes',
  accessories: 'Bags & extras',
}

interface TripPlannerProps {
  items: ClothingItem[]
  profile: UserProfile | null
  feedback: RecommendationFeedback[]
}

export function TripPlanner({ items, profile, feedback }: TripPlannerProps) {
  const navigate = useNavigate()
  const [destination, setDestination] = useState<TripDestination | null>(null)
  const [weather, setWeather] = useState<WeatherCondition>('warm')
  const [days, setDays] = useState(4)
  const [extras, setExtras] = useState<TripExtra[]>([])
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pickDestination = (value: TripDestination) => {
    setDestination(value)
    setWeather(DESTINATIONS[value].weather)
  }
  const toggleExtra = (value: TripExtra) =>
    setExtras((current) => current.includes(value) ? current.filter((extra) => extra !== value) : [...current, value])

  const run = async (nextAttempt: number) => {
    if (!destination) return
    setBusy(true)
    setError(null)
    try {
      const result = await planTrip({ destination, days, weather, extras }, items, profile, feedback, nextAttempt)
      setPlan(result)
      setAttempt(nextAttempt)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      console.error('[trip] Planning failed', err instanceof Error ? err.message : err)
      setError('Couldn’t plan this trip. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const shop = (search: string) => navigate('/discover', { state: { search } })

  if (plan) {
    return <TripResult plan={plan} busy={busy} onAgain={() => void run(attempt + 1)} onChange={() => setPlan(null)} onShop={shop} />
  }

  return (
    <div className="max-w-3xl">
      <header className="mb-8">
        <h1 className="font-display text-3xl lg:text-5xl font-medium leading-tight text-text-primary text-balance">Where are you going?</h1>
        <p className="mt-3 text-base leading-relaxed text-text-muted">We’ll pack a small capsule from your Kloset, with a look for every day.</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {(Object.keys(DESTINATIONS) as TripDestination[]).map((value) => {
          const on = destination === value
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => pickDestination(value)}
              className={clsx(
                'rounded-3xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow',
                on ? 'border-dark-purple bg-dark-purple text-butter-yellow shadow-soft' : 'border-text-primary/15 bg-surface text-text-primary hover:border-text-primary/40'
              )}
            >
              <span className="block font-display text-xl">{DESTINATIONS[value].label}</span>
              <span className={clsx('mt-1 block text-sm', on ? 'text-butter-yellow/80' : 'text-text-muted')}>{DESTINATIONS[value].hint}</span>
            </button>
          )
        })}
      </div>

      {destination && (
        <div className="mt-8 space-y-8">
          <section>
            <h2 className="mb-3 font-serif text-xl text-text-primary">Weather there</h2>
            <div className="flex flex-wrap gap-2">
              {WEATHER.map((option) => <Chip key={option.value} on={weather === option.value} onClick={() => setWeather(option.value)}>{option.label}</Chip>)}
            </div>
          </section>

          <section>
            <h2 className="mb-3 font-serif text-xl text-text-primary">How many days?</h2>
            <div className="inline-flex items-center gap-4 rounded-full border border-text-primary/15 bg-surface px-2 py-1.5">
              <button type="button" aria-label="Fewer days" disabled={days <= MIN_DAYS} onClick={() => setDays((n) => Math.max(MIN_DAYS, n - 1))} className="flex h-9 w-9 items-center justify-center rounded-full text-text-primary hover:bg-text-primary/[0.06] disabled:opacity-30"><Minus size={16} /></button>
              <span className="min-w-16 text-center text-base font-medium text-text-primary" aria-live="polite">{days} days</span>
              <button type="button" aria-label="More days" disabled={days >= MAX_DAYS} onClick={() => setDays((n) => Math.min(MAX_DAYS, n + 1))} className="flex h-9 w-9 items-center justify-center rounded-full text-text-primary hover:bg-text-primary/[0.06] disabled:opacity-30"><Plus size={16} /></button>
            </div>
            <p className="mt-2 text-xs text-text-muted">Travel days included.</p>
          </section>

          <section>
            <div className="mb-3 flex items-baseline gap-2"><h2 className="font-serif text-xl text-text-primary">Anything special?</h2><span className="text-xs text-text-muted">Optional</span></div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(EXTRAS) as TripExtra[]).map((value) => <Chip key={value} on={extras.includes(value)} onClick={() => toggleExtra(value)}>{EXTRAS[value]}</Chip>)}
            </div>
          </section>

          {error && <p className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-400">{error}</p>}

          <Button onClick={() => void run(0)} disabled={busy} className="gap-2">
            <Luggage size={16} />
            {busy ? 'Packing…' : 'Plan my trip'}
          </Button>
        </div>
      )}
    </div>
  )
}

function TripResult({ plan, busy, onAgain, onChange, onShop }: { plan: TripPlan; busy: boolean; onAgain: () => void; onChange: () => void; onShop: (search: string) => void }) {
  const { request, looks, packList, gaps, reminders } = plan
  const madeLooks = looks.filter((look) => look.outfit).length
  const groups = (Object.keys(CATEGORY_LABEL) as ClothingCategory[])
    .map((category) => ({ category, items: packList.filter((item) => item.category === category) }))
    .filter((group) => group.items.length > 0)

  return (
    <div className="max-w-4xl">
      <button onClick={onChange} className="mb-6 flex items-center gap-2 text-sm font-medium text-text-muted transition-colors hover:text-text-primary">
        <ArrowLeft size={16} />
        Change trip
      </button>

      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">{DESTINATIONS[request.destination].label} · {request.days} days</p>
        <h1 className="mt-2 font-display text-3xl lg:text-5xl font-medium leading-tight text-text-primary text-balance">
          Pack {packList.length} pieces, wear {madeLooks} looks
        </h1>
      </header>

      {packList.length === 0 ? (
        <p className="rounded-3xl bg-surface p-6 text-sm text-text-muted">Your Kloset doesn’t have enough pieces for this trip yet. Add a few, or see what to shop below.</p>
      ) : (
        <section aria-label="Pack list" className="rounded-3xl bg-surface p-5 sm:p-6 shadow-soft">
          <h2 className="mb-4 font-serif text-xl text-text-primary">Pack list</h2>
          <div className="space-y-5">
            {groups.map((group) => (
              <div key={group.category}>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-text-muted">{CATEGORY_LABEL[group.category]}</h3>
                <ul className="flex flex-wrap gap-3">
                  {group.items.map((item) => (
                    <li key={item.id} className="w-24">
                      <Thumb item={item} />
                      <span className="mt-1.5 block truncate text-xs text-text-primary" title={item.name}>{item.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {(gaps.length > 0 || reminders.length > 0) && (
        <section aria-label="Missing for this trip" className="mt-6 rounded-3xl border border-butter-yellow/40 bg-butter-yellow/10 p-5 sm:p-6">
          <h2 className="mb-3 font-serif text-xl text-text-primary">Missing for this trip</h2>
          <ul className="space-y-3">
            {gaps.map((gap) => (
              <li key={gap.label} className="flex flex-wrap items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text-primary">{gap.label}</span>
                  <span className="block text-xs text-text-muted">{gap.why}</span>
                </span>
                <button type="button" onClick={() => onShop(gap.search)} className="inline-flex items-center gap-1.5 rounded-full border border-text-primary/20 bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:border-text-primary/50">
                  <ShoppingBag size={13} />
                  Shop
                </button>
              </li>
            ))}
            {reminders.map((reminder) => <li key={reminder} className="text-sm text-text-primary">Don’t forget: {reminder}</li>)}
          </ul>
        </section>
      )}

      <section aria-label="Day by day" className="mt-8">
        <h2 className="mb-4 font-serif text-xl text-text-primary">Day by day</h2>
        <ol className="grid gap-4 sm:grid-cols-2">
          {looks.map((look, index) => (
            <li key={`${look.label}-${index}`} className="rounded-3xl bg-surface p-4 shadow-soft">
              <h3 className="text-sm font-semibold text-text-primary">{look.label}</h3>
              {look.outfit ? (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {look.outfit.items.map(({ item }) => (
                    <li key={item.id} className="w-16" title={item.name}>
                      <Thumb item={item} small />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-text-muted">Nothing packed suits this one. See what’s missing above.</p>
              )}
            </li>
          ))}
        </ol>
      </section>

      <div className="mt-8 flex flex-wrap gap-3">
        <Button onClick={onAgain} disabled={busy} className="gap-2">
          <RefreshCw size={15} />
          {busy ? 'Packing…' : 'Plan again'}
        </Button>
        <Button variant="secondary" onClick={onChange}>Change trip</Button>
      </div>
    </div>
  )
}

function Thumb({ item, small = false }: { item: ClothingItem; small?: boolean }) {
  const url = useItemImage(item)
  return (
    <span className={clsx('flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl bg-warm-cream', small && 'rounded-xl')}>
      {url ? <img src={url} alt={item.name} loading="lazy" className="h-full w-full object-contain" /> : <span className="px-1 text-center text-[10px] leading-tight text-text-muted">{item.name}</span>}
    </span>
  )
}

function Chip({ children, on, onClick }: { children: React.ReactNode; on: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={clsx('rounded-full border px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow', on ? 'border-dark-purple bg-dark-purple text-butter-yellow shadow-soft' : 'border-text-primary/15 bg-surface text-text-primary hover:border-text-primary/40')}>{children}</button>
}
