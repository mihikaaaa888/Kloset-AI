import { useNavigate } from 'react-router-dom'
import { ArrowRight, Luggage } from 'lucide-react'
import { Thumb, dateRange, shortDate } from '@/components/stylist/tripUi'
import { localDateKey, piecesFor, tripTiming, type SavedTrip } from '@/lib/tripPlanner'
import { useTrips } from '@/store/tripStore'
import type { ClothingItem } from '@/types'

// Home, during a saved trip: today's look ("Day 2 of 5"). In the three days
// before it starts: a nudge to pack, with the pack list.

const PACKING_NUDGE_DAYS = 3

export function TripTodayCard({ userId, items }: { userId: string | undefined; items: ClothingItem[] }) {
  const navigate = useNavigate()
  const trips = useTrips(userId)
  const today = localDateKey()

  const current = trips.find((trip) => tripTiming(trip, today).kind === 'during')
  const soon = current ? undefined : trips
    .filter((trip) => { const t = tripTiming(trip, today); return t.kind === 'upcoming' && t.daysUntil <= PACKING_NUDGE_DAYS })
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  const trip: SavedTrip | undefined = current ?? soon
  if (!trip) return null

  const timing = tripTiming(trip, today)
  const open = (day?: number) => navigate('/stylist?mode=trip', { state: { tripId: trip.id, day } })

  if (timing.kind === 'during') {
    const looks = trip.looks.filter((look) => look.day === timing.day)
    return (
      <section aria-label="Today on your trip" className="mb-12 rounded-3xl bg-dark-purple p-5 sm:p-7 text-butter-yellow shadow-soft">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-butter-yellow/80">
          <Luggage size={14} />
          {trip.name} · {shortDate(today)}
        </p>
        <h2 className="mt-2 font-display text-3xl sm:text-4xl font-medium leading-tight">Day {timing.day} of {trip.days}</h2>
        {looks.length === 0 && <p className="mt-3 text-sm text-butter-yellow/80">No look planned for today. Open the trip to see the rest.</p>}
        {looks.map((look, index) => {
          const pieces = piecesFor(look.itemIds, items)
          return (
            <div key={`${look.label}-${index}`} className="mt-4">
              <p className="text-sm font-medium">{look.note ?? look.label.replace(/^Day \d+:?\s*/, '') ?? 'Today'}</p>
              {pieces.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-3">
                  {pieces.map((item) => (
                    <li key={item.id} className="w-20 sm:w-24">
                      <Thumb item={item} />
                      <span className="mt-1.5 block truncate text-xs text-butter-yellow/80" title={item.name}>{item.name}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-butter-yellow/70">These pieces are no longer in your Kloset.</p>
              )}
            </div>
          )
        })}
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
          <button type="button" onClick={() => open(timing.day)} className="inline-flex items-center gap-2 text-sm font-medium underline decoration-butter-yellow/40 underline-offset-4 hover:decoration-butter-yellow">
            Change today’s look <ArrowRight size={15} />
          </button>
          <button type="button" onClick={() => open()} className="inline-flex items-center gap-2 text-sm text-butter-yellow/80 underline decoration-butter-yellow/30 underline-offset-4 hover:text-butter-yellow">
            See the whole trip
          </button>
        </div>
      </section>
    )
  }

  if (timing.kind !== 'upcoming') return null
  const pack = piecesFor(trip.packItemIds, items)
  return (
    <section aria-label="Your next trip" className="mb-12 rounded-3xl border border-text-primary/10 bg-surface p-5 sm:p-7 shadow-soft">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">
        <Luggage size={14} />
        {trip.name} · {dateRange(trip.startDate, trip.days)}
      </p>
      <h2 className="mt-2 font-display text-3xl font-medium leading-tight text-text-primary">
        {timing.daysUntil === 1 ? 'Your trip starts tomorrow' : `Your trip starts in ${timing.daysUntil} days`}
      </h2>
      <p className="mt-1 text-sm text-text-muted">Time to pack {pack.length} {pack.length === 1 ? 'piece' : 'pieces'}.</p>
      {pack.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {pack.slice(0, 8).map((item) => <li key={item.id} className="w-14" title={item.name}><Thumb item={item} small /></li>)}
        </ul>
      )}
      <button type="button" onClick={() => open()} className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-text-primary underline decoration-text-primary/25 underline-offset-4 hover:decoration-text-primary">
        See the pack list <ArrowRight size={15} />
      </button>
    </section>
  )
}
