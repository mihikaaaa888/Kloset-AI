import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { SavedTrip } from '@/lib/tripPlanner'
import { deleteTrip, fetchTrips, insertTrip, updateTrip } from '@/lib/tripService'

// Saved trips, per user. Supabase is the source of truth for signed-in users;
// this cached copy lets Home show today's trip look straight away.

const isAccountId = (userId: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)
const byStart = (a: SavedTrip, b: SavedTrip) => a.startDate.localeCompare(b.startDate)

interface TripStore {
  tripsByUser: Record<string, SavedTrip[]>
  /** Replace this browser's copy with the account's trips. */
  loadTrips: (userId: string) => Promise<void>
  /** Save a trip; resolves to the saved trip, or null if it couldn't be saved. */
  saveTrip: (userId: string, trip: Omit<SavedTrip, 'id' | 'createdAt'>) => Promise<SavedTrip | null>
  /** Replace a saved trip (edited looks); resolves false if the account copy couldn't be updated. */
  replaceTrip: (userId: string, trip: SavedTrip) => Promise<boolean>
  removeTrip: (userId: string, id: string) => Promise<boolean>
}

export const useTripStore = create<TripStore>()(
  persist(
    (set) => ({
      tripsByUser: {},
      loadTrips: async (userId) => {
        if (!isAccountId(userId)) return
        const trips = await fetchTrips(userId)
        if (trips) set((state) => ({ tripsByUser: { ...state.tripsByUser, [userId]: trips.sort(byStart) } }))
      },
      saveTrip: async (userId, trip) => {
        const saved = isAccountId(userId)
          ? await insertTrip(userId, trip)
          : { ...trip, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
        if (!saved) return null
        set((state) => ({ tripsByUser: { ...state.tripsByUser, [userId]: [...(state.tripsByUser[userId] ?? []), saved].sort(byStart) } }))
        return saved
      },
      replaceTrip: async (userId, trip) => {
        set((state) => ({ tripsByUser: { ...state.tripsByUser, [userId]: (state.tripsByUser[userId] ?? []).map((saved) => saved.id === trip.id ? trip : saved).sort(byStart) } }))
        return isAccountId(userId) ? updateTrip(userId, trip) : true
      },
      removeTrip: async (userId, id) => {
        if (isAccountId(userId) && !(await deleteTrip(userId, id))) return false
        set((state) => ({ tripsByUser: { ...state.tripsByUser, [userId]: (state.tripsByUser[userId] ?? []).filter((trip) => trip.id !== id) } }))
        return true
      },
    }),
    {
      name: 'kloset-trips',
      // Only the cache is persisted; a trip from another account never shows.
      partialize: (state) => ({ tripsByUser: state.tripsByUser }),
    }
  )
)

/** Trips for a user, soonest first. */
export function useTrips(userId: string | undefined): SavedTrip[] {
  return useTripStore((state) => (userId ? state.tripsByUser[userId] : undefined) ?? EMPTY)
}
const EMPTY: SavedTrip[] = []
