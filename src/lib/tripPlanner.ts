import { buildOutfitNow } from '@/lib/stylist'
import type { OutfitSuggestion, StyleRequest, TripSetting, WeatherCondition } from '@/lib/stylist'
import type { RecommendationFeedback } from '@/lib/recommendationFeedback'
import type { ClothingCategory, ClothingItem, Occasion, UserProfile } from '@/types'

// Pack for a trip: a small capsule from the person's own Kloset that covers
// every day of the trip, built where they're going (beach, city, cold,
// festive), with a look for the travel day and any extras (a dinner out, an
// active day, a pool day). Pieces repeat on purpose: each category has a
// packing limit, and once it's full the rest of the trip reuses what's packed.
// The usual outfit rules (colour clashes, prints, occasion) still apply.

export type TripDestination = 'beach' | 'city' | 'cold' | 'festive'
export type TripExtra = 'dinner' | 'active' | 'pool'

export interface TripRequest {
  destination: TripDestination
  /** Days away, travel days included: 2 to 14. */
  days: number
  weather: WeatherCondition
  extras: TripExtra[]
  /** First day, local date "YYYY-MM-DD". Optional: a plan can be made without dates. */
  startDate?: string
  /** The itinerary, if they have one: a short note per day ("brunch then museum", "sangeet"), keyed by day number. */
  notes?: Record<number, string>
}

export const MAX_NOTE = 80

export interface TripLook {
  label: string
  /** Where it's worn, so a shuffled look still suits the place. */
  setting?: TripSetting
  /** The day's itinerary note, if one was given. */
  note?: string
  /** Which day of the trip it's for (1 = travel day); null for an extra worn any day, like a dinner out. */
  day: number | null
  occasion: Occasion
  outfit: OutfitSuggestion | null
}

export interface TripGap {
  /** What to add, in plain words: "Sandals or slides". */
  label: string
  /** Why it matters for this trip. */
  why: string
  /** A Shop search for it. */
  search: string
}

export interface TripPlan {
  request: TripRequest
  looks: TripLook[]
  /** Every piece to pack, in category order. */
  packList: ClothingItem[]
  gaps: TripGap[]
  /** Things to pack that Kloset doesn't keep (swimwear). */
  reminders: string[]
}

export const DESTINATIONS: Record<TripDestination, { label: string; hint: string; weather: WeatherCondition }> = {
  beach: { label: 'Beach', hint: 'Goa, Bali: linen, sandals, light colours', weather: 'hot' },
  city: { label: 'City break', hint: 'Walking all day, one dinner out', weather: 'warm' },
  cold: { label: 'Hills or cold', hint: 'Manali, Europe in winter: layers, boots', weather: 'cold' },
  festive: { label: 'Wedding or festive', hint: 'Functions plus a few easy days', weather: 'warm' },
}

export const EXTRAS: Record<TripExtra, string> = {
  dinner: 'A dinner out',
  active: 'An active day (hike, long walks)',
  pool: 'A pool or beach day',
}

export const MIN_DAYS = 2
export const MAX_DAYS = 14

const CATEGORY_ORDER: ClothingCategory[] = ['tops', 'dresses', 'bottoms', 'outerwear', 'shoes', 'accessories']

/** The most of each kind of piece to pack: past this, the trip reuses what's packed. */
function packingLimits(request: TripRequest): Record<ClothingCategory, number> {
  const { days, destination, extras } = request
  return {
    tops: Math.max(2, Math.ceil(days * 0.6)),
    dresses: Math.max(1, Math.ceil(days / 3)),
    bottoms: Math.max(2, Math.ceil(days / 3)),
    outerwear: destination === 'cold' ? 2 : 1,
    shoes: 2 + (extras.includes('dinner') || destination === 'festive' ? 1 : 0) + (extras.includes('active') ? 1 : 0),
    accessories: 2,
  }
}

/** The looks the trip needs, in order. The trip home re-wears the travel-day look. */
type Slot = { label: string; day: number | null; occasion: Occasion; setting?: TripSetting; note?: string }
/** What a day's itinerary note asks for. First match wins: functions, then active, travel, evening, beach, work. */
export function slotForNote(note: string, place: TripSetting): Pick<Slot, 'occasion' | 'setting'> {
  const text = note.toLowerCase()
  if (/\b(wedding|sangeet|mehndi|mehendi|haldi|reception|puja\b|pooja|function|ceremony|engagement|roka|cocktail|party|festival|diwali|eid\b|garba)/.test(text)) return { occasion: 'special-event', setting: place }
  if (/\b(hike|hiking|trek|gym|run(ning)?\b|cycl|bike|safari|climb|yoga|rafting|ski(ing)?\b|sport)/.test(text)) return { occasion: 'gym', setting: 'active' }
  if (/\b(flight|fly(ing)?\b|airport|train|drive|road.?trip|travel|check.?out|depart|head home|bus\b)/.test(text)) return { occasion: 'travel' }
  if (/\b(dinner|date\b|club|bars?\b|night out|drinks|concert|shows?\b|theatre|theater)/.test(text)) return { occasion: 'date-night', setting: place }
  if (/\b(beach|pool|swim|snorkel|boat|cruise|island|surf)/.test(text)) return { occasion: 'casual', setting: 'beach' }
  if (/\b(meeting|work|conference|office|client|presentation)/.test(text)) return { occasion: 'work', setting: place }
  return { occasion: 'casual', setting: place }
}

function schedule(request: TripRequest): Slot[] {
  const { days, destination, extras } = request
  const place: TripSetting = destination
  const noteFor = (day: number) => request.notes?.[day]?.trim().slice(0, MAX_NOTE) || undefined
  const fromNote = (day: number, note: string): Slot => ({ ...slotForNote(note, place), label: `Day ${day}`, day, note })

  // Day 1 dresses for the journey (no setting): comfort and a layer, unless the note says otherwise.
  const firstNote = noteFor(1)
  // A beach or winter trip's travel days still lean that way (sandals and linen, or a warm layer).
  const travelSetting: TripSetting | undefined = destination === 'beach' || destination === 'cold' ? destination : undefined
  const looks: Slot[] = [firstNote ? fromNote(1, firstNote) : { label: 'Day 1: travel day', day: 1, occasion: 'travel', setting: travelSetting }]
  // Full days between arriving and the trip home.
  const fullDays = Math.max(1, days - (days > 2 ? 2 : 1))
  const special: Slot[] = []
  if (extras.includes('active')) special.push({ label: 'active day', day: null, occasion: 'gym', setting: 'active' })
  if (extras.includes('pool')) special.push({ label: 'pool or beach day', day: null, occasion: 'casual', setting: 'beach' })
  for (let day = 0; day < fullDays; day++) {
    const number = day + 2
    const note = noteFor(number)
    if (note) { looks.push(fromNote(number, note)); continue }
    // Festive trips: every other full day is a function, starting with the first.
    if (destination === 'festive' && day % 2 === 0) {
      looks.push({ label: `Day ${number}: function`, day: number, occasion: 'special-event', setting: place })
      continue
    }
    // Extras take the later days, so the first full day is an easy one.
    const extra = day > 0 ? special.shift() : undefined
    looks.push(extra ? { ...extra, label: `Day ${number}: ${extra.label}`, day: number } : { label: `Day ${number}`, day: number, occasion: 'casual', setting: place })
  }
  // Anything that didn't get its own day (a short trip) still gets a look.
  for (const extra of special) looks.push({ ...extra, label: extra.label[0].toUpperCase() + extra.label.slice(1) })
  if (extras.includes('dinner')) looks.push({ label: 'Dinner out', day: null, occasion: 'date-night', setting: place })
  return looks
}

const words = (item: ClothingItem) => `${item.name} ${item.subcategory ?? ''} ${item.material ?? ''}`.toLowerCase()
const has = (wardrobe: ClothingItem[], category: ClothingCategory | null, pattern: RegExp) =>
  wardrobe.some((item) => (category === null || item.category === category) && pattern.test(words(item)))

/** What the trip calls for that the Kloset doesn't have. */
function findGaps(request: TripRequest, wardrobe: ClothingItem[], looks: TripLook[]): TripGap[] {
  const gaps: TripGap[] = []
  const need = (missing: boolean, gap: TripGap) => { if (missing && !gaps.some((g) => g.label === gap.label)) gaps.push(gap) }
  const { destination, extras } = request
  // Beach shopping leans boho: colour, florals, crochet and net, linen, shells, straw.
  if (destination === 'beach' || extras.includes('pool')) {
    need(!has(wardrobe, 'shoes', /sandal|slide|flip.?flop|thong|espadrille|kolhapuri/), { label: 'Flat or embellished sandals', why: 'for sand and wet days', search: 'boho embellished flat sandals' })
    need(!has(wardrobe, null, /kaftan|cover.?up|sarong|kimono|crochet|\bnet\b|mesh/), { label: 'A crochet or net cover-up', why: 'over swimwear, to and from the water', search: 'crochet beach cover up' })
    need(!has(wardrobe, 'accessories', /sunglass|hat|cap/), { label: 'A straw sun hat or sunglasses', why: 'for the sun', search: 'straw sun hat' })
  }
  if (destination === 'beach') {
    need(!has(wardrobe, 'dresses', /floral|print|sundress|maxi|tier|slip|linen|cotton|boho/), { label: 'A floral sundress', why: 'one piece for beach days and dinner', search: 'floral boho sundress' })
    need(!has(wardrobe, 'bottoms', /skirt|shorts/), { label: 'A flowy skirt or shorts', why: 'cooler than jeans in the heat', search: 'boho tiered maxi skirt' })
    need(!has(wardrobe, null, /linen/), { label: 'A linen set', why: 'breathable, and the pieces work apart too', search: 'linen co-ord set' })
    need(!has(wardrobe, 'accessories', /straw|crochet|raffia|rattan|wicker|jute|shell|woven/), { label: 'A straw or crochet bag', why: 'the beach bag that finishes the look', search: 'straw beach bag' })
    need(!has(wardrobe, 'accessories', /shell|cowrie|starfish|pearl|bead/), { label: 'Shell jewellery', why: 'the boho finish', search: 'shell necklace' })
  }
  if (destination === 'city') {
    need(!has(wardrobe, 'shoes', /sneaker|trainer|loafer|ballet|\bflats?\b|samba|walking/), { label: 'Comfortable walking shoes', why: 'for a day on your feet', search: 'white sneakers' })
    need(!has(wardrobe, 'accessories', /crossbody|cross.?body|tote|backpack/), { label: 'A crossbody bag', why: 'hands free, close to you in crowds', search: 'crossbody bag' })
  }
  if (destination === 'cold') {
    need(!has(wardrobe, 'outerwear', /coat|puffer|parka|padded|jacket/), { label: 'A warm coat or puffer', why: 'the one piece you need most', search: 'puffer jacket' })
    need(!has(wardrobe, 'shoes', /boot/), { label: 'Boots', why: 'warm, dry feet on cold or wet ground', search: 'ankle boots' })
    need(!has(wardrobe, null, /sweater|jumper|turtleneck|thermal|knit|fleece/), { label: 'Warm knits', why: 'to layer under a coat', search: 'wool sweater' })
  }
  if (destination === 'festive') {
    need(!has(wardrobe, null, /kurta|saree|sari|lehenga|anarkali|sharara|salwar|ethnic|indian/), { label: 'Indian wear for the functions', why: 'kurta sets, sarees or a lehenga', search: 'kurta set' })
    need(!has(wardrobe, 'shoes', /jutti|mojari|kolhapuri|heel|embellish|block heel/), { label: 'Festive footwear', why: 'juttis or heels for the functions', search: 'embellished juttis' })
  }
  if (extras.includes('active')) {
    need(!has(wardrobe, 'shoes', /sneaker|trainer|running|hiking|trek/), { label: 'Trainers', why: 'for the active day', search: 'running shoes' })
  }
  if (extras.includes('dinner')) {
    need(!has(wardrobe, null, /dress|skirt|blouse|satin|silk|heel|blazer|tailored/), { label: 'Something dressier', why: 'for the dinner out', search: 'midi dress' })
  }
  // A look Kloset couldn't make at all.
  for (const look of looks) {
    if (look.outfit) continue
    need(true, { label: `Pieces for "${look.label}"`, why: 'Kloset couldn\'t make this look from your wardrobe', search: look.setting === 'beach' ? 'floral boho sundress' : look.occasion === 'special-event' ? 'kurta set' : look.occasion === 'gym' ? 'activewear' : look.occasion === 'date-night' ? 'midi dress' : 'basic tee' })
  }
  return gaps
}

/**
 * Plan a trip's capsule. `attempt` reshuffles (Plan again). Each look is built
 * from the whole Kloset until that kind of piece is at its packing limit, then
 * only from what's packed; yesterday's top and bottom sit out where possible.
 */
export async function planTrip(
  request: TripRequest,
  wardrobe: ClothingItem[],
  profile: UserProfile | null,
  feedback: RecommendationFeedback[] = [],
  attempt = 0,
): Promise<TripPlan> {
  const days = Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(request.days)))
  request = { ...request, days }
  const limits = packingLimits(request)
  const packed = new Map<string, ClothingItem>()
  const looks: TripLook[] = []
  let previous: string[] = []
  let dayBefore: string[] = []

  for (const [index, slot] of schedule(request).entries()) {
    const countIn = (category: ClothingCategory) => [...packed.values()].filter((item) => item.category === category).length
    const pool = wardrobe.filter((item) => countIn(item.category) < limits[item.category] || packed.has(item.id))
    const styleRequest: StyleRequest = {
      occasion: slot.occasion,
      setting: slot.setting,
      weather: request.weather,
      mood: slot.occasion === 'date-night' || slot.occasion === 'special-event' ? 'confident' : 'relaxed',
    }
    const result = await buildOutfitNow(styleRequest, pool, profile, attempt * 17 + index, feedback, previous)
    const outfit = result.suggestion
    if (outfit) {
      for (const { item } of outfit.items) packed.set(item.id, item)
      // Rotate tops and dresses over two days, so day 4 isn't day 2 again.
      const worn = outfit.items.filter(({ role }) => role === 'top' || role === 'dress').map(({ item }) => item.id)
      previous = [...new Set([...worn, ...dayBefore])]
      dayBefore = worn
    }
    looks.push({ label: slot.label, setting: slot.setting, note: slot.note, day: slot.day, occasion: slot.occasion, outfit })
  }
  // The trip home: the travel-day look again, so nothing extra is packed for it,
  // unless the itinerary has its own plan for that day.
  if (days > 2) {
    const homeNote = request.notes?.[days]?.trim().slice(0, MAX_NOTE)
    if (homeNote) {
      const slot = { ...slotForNote(homeNote, request.destination), label: `Day ${days}`, day: days, note: homeNote }
      const result = await buildOutfitNow({ occasion: slot.occasion, setting: slot.setting, weather: request.weather, mood: 'relaxed' }, wardrobe.filter((item) => packed.has(item.id)).length >= 3 ? wardrobe.filter((item) => packed.has(item.id)) : wardrobe, profile, attempt * 17 + 99, feedback, previous)
      if (result.suggestion) for (const { item } of result.suggestion.items) packed.set(item.id, item)
      looks.push({ ...slot, outfit: result.suggestion })
    } else {
      looks.push({ label: `Day ${days}: travel home`, day: days, occasion: 'travel', setting: looks[0].setting, outfit: looks[0].outfit })
    }
  }

  const packList = [...packed.values()].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
  const reminders = request.destination === 'beach' || request.extras.includes('pool') ? ['Swimwear (Kloset doesn\'t keep swimwear yet)'] : []
  console.log('[trip] planned', { destination: request.destination, days, looks: looks.length, pieces: packList.length, missing: looks.filter((look) => !look.outfit).length })
  return { request, looks, packList, gaps: findGaps(request, wardrobe, looks), reminders }
}

// ─── Saved trips ──────────────────────────────────────────────────────────────
// A saved trip keeps the plan as it was (piece ids per look), with its dates,
// so Home can show the same look on each day. Pieces deleted since are skipped.

export type LookTime = 'morning' | 'afternoon' | 'evening' | 'night'
export type LookDress = 'relaxed' | 'dressy'

export interface SavedTripLook {
  /** Stable id for editing; older saves may not have one. */
  id?: string
  label: string
  setting?: TripSetting
  note?: string
  /** When the look is for and how dressed up, if the user said. */
  time?: LookTime
  dress?: LookDress
  day: number | null
  occasion: Occasion
  itemIds: string[]
}

export interface SavedTrip {
  id: string
  name: string
  /** First day of the trip, local date "YYYY-MM-DD". */
  startDate: string
  days: number
  destination: TripDestination
  weather: WeatherCondition
  extras: TripExtra[]
  notes?: Record<number, string>
  looks: SavedTripLook[]
  packItemIds: string[]
  gaps: TripGap[]
  reminders: string[]
  createdAt: string
}

export const MAX_TRIP_NAME = 80

/** Today as a local date "YYYY-MM-DD" (not UTC: a trip day starts at local midnight). */
export function localDateKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

/** The trip's last day, "YYYY-MM-DD". */
export function tripEndDate(trip: Pick<SavedTrip, 'startDate' | 'days'>): string {
  const [y, m, d] = trip.startDate.split('-').map(Number)
  return localDateKey(new Date(y, m - 1, d + trip.days - 1))
}

/**
 * Where today falls: the day of the trip (1 = travel day), days until it starts,
 * or past. Days are counted on local dates.
 */
export function tripTiming(trip: Pick<SavedTrip, 'startDate' | 'days'>, today = localDateKey()):
  { kind: 'upcoming'; daysUntil: number } | { kind: 'during'; day: number } | { kind: 'past' } {
  const offset = dayIndex(today) - dayIndex(trip.startDate)
  if (offset < 0) return { kind: 'upcoming', daysUntil: -offset }
  if (offset < trip.days) return { kind: 'during', day: offset + 1 }
  return { kind: 'past' }
}

export function defaultTripName(destination: TripDestination): string {
  return { beach: 'Beach trip', city: 'City break', cold: 'Winter trip', festive: 'Wedding trip' }[destination]
}

export function toSavedTrip(plan: TripPlan, name: string, startDate: string): Omit<SavedTrip, 'id' | 'createdAt'> {
  const { request } = plan
  return {
    name: name.trim().slice(0, MAX_TRIP_NAME) || defaultTripName(request.destination),
    startDate,
    days: request.days,
    destination: request.destination,
    weather: request.weather,
    extras: request.extras,
    notes: request.notes,
    looks: plan.looks.map((look) => ({
      label: look.label,
      setting: look.setting,
      note: look.note,
      day: look.day,
      occasion: look.occasion,
      itemIds: look.outfit ? look.outfit.items.map(({ item }) => item.id) : [],
    })),
    packItemIds: plan.packList.map((item) => item.id),
    gaps: plan.gaps,
    reminders: plan.reminders,
  }
}

/** Pieces for saved ids, in order, skipping any no longer in the Kloset. */
export function piecesFor(ids: string[], wardrobe: ClothingItem[]): ClothingItem[] {
  const byId = new Map(wardrobe.map((item) => [item.id, item]))
  return ids.map((id) => byId.get(id)).filter((item): item is ClothingItem => item !== undefined)
}
