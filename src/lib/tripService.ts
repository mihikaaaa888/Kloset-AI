import { supabase } from './supabase'
import type { SavedTrip } from '@/lib/tripPlanner'

// Saved trips live on the account (supabase/trips.sql) so they show on every
// device. The trip store keeps a working copy; this keeps the server in step.

type TripRow = { id: string; name: string; start_date: string; days: number; plan: unknown; created_at: string }
type TripPlanColumn = Omit<SavedTrip, 'id' | 'name' | 'startDate' | 'days' | 'createdAt'>

function fromRow(row: TripRow): SavedTrip | null {
  const plan = row.plan as Partial<TripPlanColumn> | null
  if (!plan || !Array.isArray(plan.looks) || typeof plan.destination !== 'string') return null
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    days: row.days,
    destination: plan.destination,
    weather: plan.weather ?? 'warm',
    extras: plan.extras ?? [],
    looks: plan.looks,
    packItemIds: plan.packItemIds ?? [],
    gaps: plan.gaps ?? [],
    reminders: plan.reminders ?? [],
    createdAt: row.created_at,
  }
}

export async function fetchTrips(userId: string): Promise<SavedTrip[] | null> {
  const { data, error } = await supabase
    .from('trips')
    .select('id, name, start_date, days, plan, created_at')
    .eq('user_id', userId)
    .order('start_date', { ascending: true })
    .limit(100)
  if (error) {
    // Most likely supabase/trips.sql hasn't been run yet; keep the local copy.
    console.warn('[trips] could not load saved trips:', error.message)
    return null
  }
  return (data as TripRow[] ?? []).map(fromRow).filter((trip): trip is SavedTrip => trip !== null)
}

export async function insertTrip(userId: string, trip: Omit<SavedTrip, 'id' | 'createdAt'>): Promise<SavedTrip | null> {
  const { name, startDate, days, ...plan } = trip
  const { data, error } = await supabase
    .from('trips')
    .insert({ user_id: userId, name, start_date: startDate, days, plan })
    .select('id, name, start_date, days, plan, created_at')
    .single()
  if (error) {
    console.warn('[trips] could not save trip:', error.message)
    return null
  }
  return fromRow(data as TripRow)
}

export async function updateTrip(userId: string, trip: SavedTrip): Promise<boolean> {
  const { id, name, startDate, days, createdAt: _createdAt, ...plan } = trip
  const { error } = await supabase
    .from('trips')
    .update({ name, start_date: startDate, days, plan })
    .eq('user_id', userId)
    .eq('id', id)
  if (error) console.warn('[trips] could not update trip:', error.message)
  return !error
}

export async function deleteTrip(userId: string, id: string): Promise<boolean> {
  const { error } = await supabase.from('trips').delete().eq('user_id', userId).eq('id', id)
  if (error) console.warn('[trips] could not delete trip:', error.message)
  return !error
}
