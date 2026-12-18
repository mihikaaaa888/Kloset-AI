import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, Luggage, NotebookPen, RefreshCw, ShoppingBag, Trash2 } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { useItemImage } from '@/hooks/useItemImage'
import {
  DESTINATIONS, EXTRAS, MAX_DAYS, MAX_NOTE, MAX_TRIP_NAME, MIN_DAYS,
  defaultTripName, localDateKey, piecesFor, planTrip, toSavedTrip, tripEndDate, tripTiming,
  type SavedTrip, type TripDestination, type TripExtra, type TripGap, type TripPlan,
} from '@/lib/tripPlanner'
import { useTripStore, useTrips } from '@/store/tripStore'
import type { RecommendationFeedback } from '@/lib/recommendationFeedback'
import type { WeatherCondition } from '@/lib/stylist'
import type { ClothingCategory, ClothingItem, UserProfile } from '@/types'

// Pack for a trip: where, when, and (optionally) what each day holds → a
// capsule from the person's own Kloset with a look for every day. Saved trips
// come back on Home on each day of the trip.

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

const NOTE_EXAMPLES = ['Flight, then dinner', 'Brunch and museums', 'Sangeet', 'Beach day', 'Hike']

/** "YYYY-MM-DD" plus n days. */
function addDays(dateKey: string, n: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  return localDateKey(new Date(y, m - 1, d + n))
}

/** Days from start to end, both included; NaN if a date is missing. */
function daysBetween(start: string, end: string): number {
  const toIndex = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000 }
  return start && end ? Math.round(toIndex(end) - toIndex(start)) + 1 : NaN
}

/** "Fri 20 Dec". */
export function shortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}

/** "20–24 Dec". */
export function dateRange(start: string, days: number): string {
  const [y, m, d] = start.split('-').map(Number)
  const first = new Date(y, m - 1, d)
  const last = new Date(y, m - 1, d + days - 1)
  const sameMonth = first.getMonth() === last.getMonth()
  const lastText = last.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return sameMonth ? `${first.getDate()}–${lastText}` : `${first.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${lastText}`
}

/** One look as the result screen shows it, from a fresh plan or a saved trip. */
interface ShownLook { label: string; note?: string; day: number | null; items: ClothingItem[] }
interface ShownTrip {
  name: string
  destination: TripDestination
  startDate?: string
  days: number
  looks: ShownLook[]
  packList: ClothingItem[]
  gaps: TripGap[]
  reminders: string[]
}

function fromPlan(plan: TripPlan, name: string): ShownTrip {
  return {
    name,
    destination: plan.request.destination,
    startDate: plan.request.startDate,
    days: plan.request.days,
    looks: plan.looks.map((look) => ({ label: look.label, note: look.note, day: look.day, items: look.outfit ? look.outfit.items.map(({ item }) => item) : [] })),
    packList: plan.packList,
    gaps: plan.gaps,
    reminders: plan.reminders,
  }
}

function fromSaved(trip: SavedTrip, wardrobe: ClothingItem[]): ShownTrip {
  return {
    name: trip.name,
    destination: trip.destination,
    startDate: trip.startDate,
    days: trip.days,
    looks: trip.looks.map((look) => ({ label: look.label, note: look.note, day: look.day, items: piecesFor(look.itemIds, wardrobe) })),
    packList: piecesFor(trip.packItemIds, wardrobe),
    gaps: trip.gaps,
    reminders: trip.reminders,
  }
}

interface TripPlannerProps {
  items: ClothingItem[]
  profile: UserProfile | null
  feedback: RecommendationFeedback[]
}

export function TripPlanner({ items, profile, feedback }: TripPlannerProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const userId = profile?.id ?? 'guest'
  const trips = useTrips(userId)
  const saveTrip = useTripStore((state) => state.saveTrip)
  const removeTrip = useTripStore((state) => state.removeTrip)

  const today = localDateKey()
  const [destination, setDestination] = useState<TripDestination | null>(null)
  const [weather, setWeather] = useState<WeatherCondition>('warm')
  const [startDate, setStartDate] = useState(addDays(today, 1))
  const [endDate, setEndDate] = useState(addDays(today, 4))
  const [extras, setExtras] = useState<TripExtra[]>([])
  const [showItinerary, setShowItinerary] = useState(false)
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [openTripId, setOpenTripId] = useState<string | null>((location.state as { tripId?: string } | null)?.tripId ?? null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Home's "See the whole trip" opens a saved trip; clear it so Back works normally.
  useEffect(() => {
    if ((location.state as { tripId?: string } | null)?.tripId) navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, [location.state, location.pathname, location.search, navigate])

  const days = daysBetween(startDate, endDate)
  const datesError = !Number.isFinite(days) ? 'Pick both dates.'
    : days < MIN_DAYS ? `A trip needs at least ${MIN_DAYS} days.`
      : days > MAX_DAYS ? `Up to ${MAX_DAYS} days for now.`
        : null
  const dayList = datesError ? [] : Array.from({ length: days }, (_, index) => index + 1)

  const pickDestination = (value: TripDestination) => {
    setDestination(value)
    setWeather(DESTINATIONS[value].weather)
  }
  const toggleExtra = (value: TripExtra) =>
    setExtras((current) => current.includes(value) ? current.filter((extra) => extra !== value) : [...current, value])
  const changeStart = (value: string) => {
    // Keep the trip length when the start moves.
    const length = Number.isFinite(days) && days >= 1 ? days : 4
    setStartDate(value)
    if (value) setEndDate(addDays(value, length - 1))
  }

  const run = async (nextAttempt: number) => {
    if (!destination || datesError) return
    setBusy(true)
    setError(null)
    // Only notes for days inside the trip.
    const tripNotes = Object.fromEntries(Object.entries(notes).filter(([day, note]) => Number(day) <= days && note.trim()))
    try {
      const result = await planTrip({ destination, days, weather, extras, startDate, notes: tripNotes }, items, profile, feedback, nextAttempt)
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

  const openTrip = trips.find((trip) => trip.id === openTripId)
  if (openTrip) {
    return (
      <TripResult
        trip={fromSaved(openTrip, items)}
        onBack={() => setOpenTripId(null)}
        backLabel="All trips"
        onShop={shop}
        actions={
          <Button
            variant="secondary"
            className="gap-2"
            onClick={async () => {
              if (!window.confirm(`Delete “${openTrip.name}”?`)) return
              if (await removeTrip(userId, openTrip.id)) setOpenTripId(null)
              else setError('Couldn’t delete this trip. Try again.')
            }}
          >
            <Trash2 size={15} />
            Delete trip
          </Button>
        }
      />
    )
  }

  if (plan) {
    return (
      <TripResult
        trip={fromPlan(plan, defaultTripName(plan.request.destination))}
        onBack={() => setPlan(null)}
        backLabel="Change trip"
        onShop={shop}
        save={
          <SaveTripPanel
            plan={plan}
            onSave={async (name) => {
              const saved = await saveTrip(userId, toSavedTrip(plan, name, plan.request.startDate ?? startDate))
              return saved !== null
            }}
          />
        }
        actions={
          <>
            <Button onClick={() => void run(attempt + 1)} disabled={busy} className="gap-2">
              <RefreshCw size={15} />
              {busy ? 'Packing…' : 'Plan again'}
            </Button>
            <Button variant="secondary" onClick={() => setPlan(null)}>Change trip</Button>
          </>
        }
      />
    )
  }

  return (
    <div className="max-w-3xl">
      {trips.length > 0 && <SavedTripsList trips={trips} today={today} onOpen={setOpenTripId} />}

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
            <h2 className="mb-3 font-serif text-xl text-text-primary">When?</h2>
            <div className="flex flex-wrap items-end gap-4">
              <DateField label="From" value={startDate} min={today} onChange={changeStart} />
              <DateField label="To" value={endDate} min={startDate || today} onChange={setEndDate} />
              {!datesError && <span className="pb-3 text-sm text-text-muted">{days} days, travel days included</span>}
            </div>
            {datesError && <p className="mt-2 text-xs text-red-700 dark:text-red-400">{datesError}</p>}
          </section>

          <section>
            <div className="mb-3 flex items-baseline gap-2"><h2 className="font-serif text-xl text-text-primary">Your itinerary</h2><span className="text-xs text-text-muted">Optional</span></div>
            {!showItinerary ? (
              <button
                type="button"
                onClick={() => setShowItinerary(true)}
                disabled={dayList.length === 0}
                className="inline-flex items-center gap-2 rounded-full border border-text-primary/15 bg-surface px-4 py-2.5 text-sm font-medium text-text-primary hover:border-text-primary/40 disabled:opacity-40"
              >
                <NotebookPen size={15} />
                Add what each day holds
              </button>
            ) : (
              <>
                <p className="mb-3 text-sm text-text-muted">A few words per day, like “{NOTE_EXAMPLES[0]}” or “{NOTE_EXAMPLES[2]}”. Each day’s look follows its note; leave a day blank to let us choose.</p>
                <ol className="space-y-2">
                  {dayList.map((day) => (
                    <li key={day} className="flex items-center gap-3 rounded-2xl border border-text-primary/10 bg-surface px-4 py-2">
                      <span className="w-28 flex-shrink-0 text-sm text-text-primary">
                        <span className="font-medium">Day {day}</span>
                        <span className="block text-xs text-text-muted">{shortDate(addDays(startDate, day - 1))}</span>
                      </span>
                      <input
                        value={notes[day] ?? ''}
                        onChange={(event) => setNotes((current) => ({ ...current, [day]: event.target.value.slice(0, MAX_NOTE) }))}
                        maxLength={MAX_NOTE}
                        placeholder={day === 1 ? 'Travel day' : NOTE_EXAMPLES[(day - 1) % NOTE_EXAMPLES.length]}
                        aria-label={`Day ${day} plan`}
                        className="min-w-0 flex-1 bg-transparent py-2 text-sm text-text-primary placeholder:text-text-muted/70 focus:outline-none"
                      />
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-baseline gap-2"><h2 className="font-serif text-xl text-text-primary">Anything special?</h2><span className="text-xs text-text-muted">Optional</span></div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(EXTRAS) as TripExtra[]).map((value) => <Chip key={value} on={extras.includes(value)} onClick={() => toggleExtra(value)}>{EXTRAS[value]}</Chip>)}
            </div>
          </section>

          {error && <p className="rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-400">{error}</p>}

          <Button onClick={() => void run(0)} disabled={busy || datesError !== null} className="gap-2">
            <Luggage size={16} />
            {busy ? 'Packing…' : 'Plan my trip'}
          </Button>
        </div>
      )}
    </div>
  )
}

function SavedTripsList({ trips, today, onOpen }: { trips: SavedTrip[]; today: string; onOpen: (id: string) => void }) {
  // Upcoming and current first, soonest first; past trips after.
  const sorted = useMemo(() => {
    const rank = (trip: SavedTrip) => tripTiming(trip, today).kind === 'past' ? 1 : 0
    return [...trips].sort((a, b) => rank(a) - rank(b) || (rank(a) ? b.startDate.localeCompare(a.startDate) : a.startDate.localeCompare(b.startDate)))
  }, [trips, today])
  return (
    <section aria-label="Your trips" className="mb-10">
      <h2 className="mb-3 font-serif text-xl text-text-primary">Your trips</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {sorted.map((trip) => {
          const timing = tripTiming(trip, today)
          const status = timing.kind === 'during' ? `Day ${timing.day} of ${trip.days}`
            : timing.kind === 'upcoming' ? (timing.daysUntil === 1 ? 'Starts tomorrow' : `Starts in ${timing.daysUntil} days`)
              : 'Past'
          return (
            <li key={trip.id}>
              <button
                type="button"
                onClick={() => onOpen(trip.id)}
                className={clsx('w-full rounded-3xl border p-4 text-left transition-colors hover:border-text-primary/40', timing.kind === 'during' ? 'border-dark-purple bg-dark-purple text-butter-yellow' : 'border-text-primary/15 bg-surface text-text-primary', timing.kind === 'past' && 'opacity-60')}
              >
                <span className="block font-display text-lg leading-tight">{trip.name}</span>
                <span className={clsx('mt-1 block text-xs', timing.kind === 'during' ? 'text-butter-yellow/80' : 'text-text-muted')}>
                  {dateRange(trip.startDate, trip.days)} · {status}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function SaveTripPanel({ plan, onSave }: { plan: TripPlan; onSave: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState(defaultTripName(plan.request.destination))
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const start = plan.request.startDate

  if (state === 'saved') {
    return (
      <p className="mb-8 flex items-center gap-2 rounded-3xl bg-surface p-5 text-sm text-text-primary shadow-soft">
        <Check size={16} className="flex-shrink-0" />
        Saved. {start ? `Each day’s look will be on Home from ${shortDate(start)}.` : 'Find it under Your trips.'}
      </p>
    )
  }
  return (
    <form
      className="mb-8 flex flex-wrap items-end gap-3 rounded-3xl bg-surface p-5 shadow-soft"
      onSubmit={async (event) => {
        event.preventDefault()
        setState('saving')
        setState((await onSave(name)) ? 'saved' : 'failed')
      }}
    >
      <label className="min-w-48 flex-1">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-text-muted">Trip name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value.slice(0, MAX_TRIP_NAME))}
          maxLength={MAX_TRIP_NAME}
          className="w-full border-b border-text-primary/25 bg-transparent px-1 py-2 text-sm text-text-primary focus:border-text-primary focus:outline-none"
        />
      </label>
      <Button type="submit" disabled={state === 'saving'}>{state === 'saving' ? 'Saving…' : 'Save trip'}</Button>
      {state === 'failed' && <p className="w-full text-xs text-red-700 dark:text-red-400">Couldn’t save this trip. Try again.</p>}
    </form>
  )
}

function TripResult({ trip, onBack, backLabel, onShop, save, actions }: {
  trip: ShownTrip
  onBack: () => void
  backLabel: string
  onShop: (search: string) => void
  save?: React.ReactNode
  actions: React.ReactNode
}) {
  const { looks, packList, gaps, reminders } = trip
  const madeLooks = looks.filter((look) => look.items.length > 0).length
  const groups = (Object.keys(CATEGORY_LABEL) as ClothingCategory[])
    .map((category) => ({ category, items: packList.filter((item) => item.category === category) }))
    .filter((group) => group.items.length > 0)
  const today = localDateKey()
  const timing = trip.startDate ? tripTiming({ startDate: trip.startDate, days: trip.days }, today) : null

  return (
    <div className="max-w-4xl">
      <button onClick={onBack} className="mb-6 flex items-center gap-2 text-sm font-medium text-text-muted transition-colors hover:text-text-primary">
        <ArrowLeft size={16} />
        {backLabel}
      </button>

      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">
          {trip.name} · {trip.startDate ? dateRange(trip.startDate, trip.days) : `${trip.days} days`}
        </p>
        <h1 className="mt-2 font-display text-3xl lg:text-5xl font-medium leading-tight text-text-primary text-balance">
          Pack {packList.length} pieces, wear {madeLooks} looks
        </h1>
      </header>

      {save}

      <section aria-label="Day by day" className="mb-8">
        <h2 className="mb-4 font-serif text-xl text-text-primary">Day by day</h2>
        <ol className="grid gap-4 sm:grid-cols-2">
          {looks.map((look, index) => {
            const date = trip.startDate && look.day !== null ? addDays(trip.startDate, look.day - 1) : null
            const isToday = timing?.kind === 'during' && look.day === timing.day
            return (
              <li key={`${look.label}-${index}`} className={clsx('rounded-3xl bg-surface p-4 shadow-soft', isToday && 'ring-2 ring-butter-yellow')}>
                <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-text-primary">
                  {look.label}
                  {date && <span className="text-xs font-normal text-text-muted">{shortDate(date)}</span>}
                  {isToday && <span className="rounded-full bg-butter-yellow px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-dark-purple">Today</span>}
                </h3>
                {look.note && <p className="mt-1 text-xs italic text-text-muted">{look.note}</p>}
                {look.items.length > 0 ? (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {look.items.map((item) => (
                      <li key={item.id} className="w-16" title={item.name}>
                        <Thumb item={item} small />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-text-muted">Nothing packed suits this one. See what’s missing below.</p>
                )}
              </li>
            )
          })}
        </ol>
      </section>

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

      <div className="mt-8 flex flex-wrap gap-3">{actions}</div>
    </div>
  )
}

function DateField({ label, value, min, onChange }: { label: string; value: string; min: string; onChange: (value: string) => void }) {
  return (
    <label>
      <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-text-muted">{label}</span>
      <input
        type="date"
        value={value}
        min={min}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-full border border-text-primary/15 bg-surface px-4 py-2.5 text-sm text-text-primary focus:border-text-primary/40 focus:outline-none"
      />
    </label>
  )
}

export function Thumb({ item, small = false }: { item: ClothingItem; small?: boolean }) {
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

export { tripEndDate }
