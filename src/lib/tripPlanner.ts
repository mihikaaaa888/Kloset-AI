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
}

export interface TripLook {
  label: string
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
type Slot = { label: string; occasion: Occasion; setting?: TripSetting }
function schedule(request: TripRequest): Slot[] {
  const { days, destination, extras } = request
  const place: TripSetting = destination
  // The travel day dresses for the journey (no setting): comfort and a layer.
  const looks: Slot[] = [{ label: 'Day 1: travel day', occasion: 'travel' }]
  // Full days between arriving and the trip home.
  const fullDays = Math.max(1, days - (days > 2 ? 2 : 1))
  const special: Slot[] = []
  if (extras.includes('active')) special.push({ label: 'active day', occasion: 'gym', setting: 'active' })
  if (extras.includes('pool')) special.push({ label: 'pool or beach day', occasion: 'casual', setting: 'beach' })
  for (let day = 0; day < fullDays; day++) {
    const number = day + 2
    // Festive trips: every other full day is a function, starting with the first.
    if (destination === 'festive' && day % 2 === 0) {
      looks.push({ label: `Day ${number}: function`, occasion: 'special-event', setting: place })
      continue
    }
    // Extras take the later days, so the first full day is an easy one.
    const extra = day > 0 ? special.shift() : undefined
    looks.push(extra ? { ...extra, label: `Day ${number}: ${extra.label}` } : { label: `Day ${number}`, occasion: 'casual', setting: place })
  }
  // Anything that didn't get its own day (a short trip) still gets a look.
  for (const extra of special) looks.push({ ...extra, label: extra.label[0].toUpperCase() + extra.label.slice(1) })
  if (extras.includes('dinner')) looks.push({ label: 'Dinner out', occasion: 'date-night', setting: place })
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
  if (destination === 'beach' || extras.includes('pool')) {
    need(!has(wardrobe, 'shoes', /sandal|slide|flip.?flop|espadrille|kolhapuri/), { label: 'Sandals or slides', why: 'for sand and wet days', search: 'flat sandals' })
    need(!has(wardrobe, null, /kaftan|cover.?up|sarong|kimono/), { label: 'A cover-up or kaftan', why: 'over swimwear, to and from the water', search: 'beach kaftan' })
    need(!has(wardrobe, 'accessories', /sunglass|hat|cap/), { label: 'Sunglasses or a sun hat', why: 'for the sun', search: 'sun hat' })
  }
  if (destination === 'beach') {
    need(!has(wardrobe, null, /linen|cotton|shorts|sundress/), { label: 'Light linen or cotton pieces', why: 'breathable in the heat', search: 'linen shirt' })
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
    need(true, { label: `Pieces for "${look.label}"`, why: 'Kloset couldn\'t make this look from your wardrobe', search: look.occasion === 'special-event' ? 'kurta set' : look.occasion === 'gym' ? 'activewear' : look.occasion === 'date-night' ? 'midi dress' : 'basic tee' })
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
      previous = outfit.items.filter(({ role }) => role === 'top' || role === 'dress').map(({ item }) => item.id)
    }
    looks.push({ label: slot.label, occasion: slot.occasion, outfit })
  }
  // The trip home: the travel-day look again, so nothing extra is packed for it.
  if (days > 2) looks.push({ label: `Day ${days}: travel home`, occasion: 'travel', outfit: looks[0].outfit })

  const packList = [...packed.values()].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
  const reminders = request.destination === 'beach' || request.extras.includes('pool') ? ['Swimwear (Kloset doesn\'t keep swimwear yet)'] : []
  console.log('[trip] planned', { destination: request.destination, days, looks: looks.length, pieces: packList.length, missing: looks.filter((look) => !look.outfit).length })
  return { request, looks, packList, gaps: findGaps(request, wardrobe, looks), reminders }
}
