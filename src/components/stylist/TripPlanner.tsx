import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Luggage, NotebookPen, RefreshCw, Trash2 } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { Chip, addDays, dateRange, shortDate } from '@/components/stylist/tripUi'
import { TripView, draftFromPlan, draftFromSaved, draftToSaved, type TripDraft } from '@/components/stylist/TripView'
import {
  DESTINATIONS, EXTRAS, MAX_DAYS, MAX_NOTE, MIN_DAYS,
  defaultTripName, localDateKey, planTrip, tripTiming,
  type SavedTrip, type TripDestination, type TripExtra,
} from '@/lib/tripPlanner'
import { useTripStore, useTrips } from '@/store/tripStore'
import type { RecommendationFeedback } from '@/lib/recommendationFeedback'
import type { WeatherCondition } from '@/lib/stylist'
import type { ClothingItem, UserProfile } from '@/types'

// Pack for a trip: where, when, and (optionally) what each day holds → a
// capsule from the person's own Kloset with a look for every day. Each day
// opens to its looks, which can be changed like any outfit. Saved trips come
// back on Home on each day of the trip.

const WEATHER: Array<{ value: WeatherCondition; label: string }> = [
  { value: 'hot', label: 'Hot' },
  { value: 'warm', label: 'Warm' },
  { value: 'cool', label: 'Cool' },
  { value: 'cold', label: 'Cold' },
  { value: 'rainy', label: 'Rainy' },
]

const NOTE_EXAMPLES = ['Flight, then dinner', 'Brunch and museums', 'Sangeet', 'Beach day', 'Hike']

/** Days from start to end, both included; NaN if a date is missing. */
function daysBetween(start: string, end: string): number {
  const toIndex = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000 }
  return start && end ? Math.round(toIndex(end) - toIndex(start)) + 1 : NaN
}

interface TripPlannerProps {
  items: ClothingItem[]
  profile: UserProfile | null
  feedback: RecommendationFeedback[]
}

type OpenState = { tripId?: string; day?: number } | null

export function TripPlanner({ items, profile, feedback }: TripPlannerProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const userId = profile?.id ?? 'guest'
  const trips = useTrips(userId)
  const saveTrip = useTripStore((state) => state.saveTrip)
  const replaceTrip = useTripStore((state) => state.replaceTrip)
  const removeTrip = useTripStore((state) => state.removeTrip)

  const today = localDateKey()
  const [destination, setDestination] = useState<TripDestination | null>(null)
  const [weather, setWeather] = useState<WeatherCondition>('warm')
  const [startDate, setStartDate] = useState(addDays(today, 1))
  const [endDate, setEndDate] = useState(addDays(today, 4))
  const [extras, setExtras] = useState<TripExtra[]>([])
  const [showItinerary, setShowItinerary] = useState(false)
  const [notes, setNotes] = useState<Record<number, string>>({})
  // The trip on screen: a fresh plan (not saved yet) or a saved one being looked at.
  const [draft, setDraft] = useState<TripDraft | null>(null)
  const [openDay, setOpenDay] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Home's trip card opens a saved trip (and today's day); clear it so Back works normally.
  const opening = (location.state as OpenState)?.tripId ? (location.state as OpenState) : null
  useEffect(() => {
    if (!opening?.tripId) return
    const trip = trips.find((saved) => saved.id === opening.tripId)
    if (trip) { setDraft(draftFromSaved(trip, items)); setOpenDay(opening.day ?? null) }
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, [opening?.tripId]) // eslint-disable-line react-hooks/exhaustive-deps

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
      setDraft(draftFromPlan(result, defaultTripName(destination), startDate))
      setOpenDay(null)
      setAttempt(nextAttempt)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      console.error('[trip] Planning failed', err instanceof Error ? err.message : err)
      setError('Couldn’t plan this trip. Try again.')
    } finally {
      setBusy(false)
    }
  }

  // Edits to a saved trip are kept straight away.
  const changeDraft = (next: TripDraft) => {
    setDraft(next)
    if (next.savedId && next.createdAt) {
      const saved: SavedTrip = { ...draftToSaved(next), id: next.savedId, createdAt: next.createdAt }
      void replaceTrip(userId, saved).then((ok) => { if (!ok) setError('Couldn’t save that change. Check your connection.') })
    }
  }

  if (draft) {
    const isSaved = draft.savedId !== null
    return (
      <>
        {error && <p className="mb-6 max-w-3xl rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-400">{error}</p>}
        <TripView
          key={`${draft.savedId ?? 'new'}-${attempt}-${openDay ?? 'all'}`}
          draft={draft}
          onChange={changeDraft}
          items={items}
          profile={profile}
          feedback={feedback}
          userId={userId}
          initialDay={openDay}
          onBack={() => { setDraft(null); setOpenDay(null); setError(null) }}
          backLabel={isSaved ? 'All trips' : 'Change trip'}
          onSave={isSaved ? undefined : async (name) => {
            const saved = await saveTrip(userId, draftToSaved({ ...draft, name }))
            if (!saved) return false
            setDraft((current) => current && { ...current, name: saved.name, savedId: saved.id, createdAt: saved.createdAt })
            return true
          }}
          actions={isSaved ? (
            <Button
              variant="secondary"
              className="gap-2"
              onClick={async () => {
                if (!draft.savedId || !window.confirm(`Delete “${draft.name}”?`)) return
                if (await removeTrip(userId, draft.savedId)) { setDraft(null); setOpenDay(null) }
                else setError('Couldn’t delete this trip. Try again.')
              }}
            >
              <Trash2 size={15} />
              Delete trip
            </Button>
          ) : (
            <>
              <Button onClick={() => void run(attempt + 1)} disabled={busy} className="gap-2">
                <RefreshCw size={15} />
                {busy ? 'Packing…' : 'Plan again'}
              </Button>
              <Button variant="secondary" onClick={() => setDraft(null)}>Change trip</Button>
            </>
          )}
        />
      </>
    )
  }

  return (
    <div className="max-w-3xl">
      {trips.length > 0 && <SavedTripsList trips={trips} today={today} onOpen={(id) => { const trip = trips.find((saved) => saved.id === id); if (trip) { setDraft(draftFromSaved(trip, items)); setOpenDay(null); window.scrollTo({ top: 0 }) } }} />}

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
            <h2 className="mb-3 font-serif text-xl text-text-primary">Your itinerary</h2>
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
            <h2 className="mb-3 font-serif text-xl text-text-primary">Anything special?</h2>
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
