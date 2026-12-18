import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, ChevronRight, Plus, ShoppingBag, Trash2 } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { OutfitResult } from '@/components/stylist/OutfitResult'
import { Thumb, addDays, dateRange, shortDate } from '@/components/stylist/tripUi'
import { buildOutfitNow, swapPiece, type OutfitItemResult, type OutfitSuggestion, type StyleRequest, type TripSetting, type WeatherCondition } from '@/lib/stylist'
import {
  DESTINATIONS, MAX_NOTE, MAX_TRIP_NAME, localDateKey, piecesFor, tripTiming,
  type LookDress, type LookTime, type SavedTrip, type TripDestination, type TripExtra, type TripGap, type TripPlan,
} from '@/lib/tripPlanner'
import { outfitSignalEvents, type OutfitSignal, type RecommendationFeedback } from '@/lib/recommendationFeedback'
import { buildSearchQueries } from '@/lib/discoverFeed'
import { smallImage, useLiveProducts } from '@/lib/liveShop'
import { updateItem as saveItemDetails } from '@/lib/wardrobeService'
import { useOutfitStore } from '@/store/outfitStore'
import { useRecommendationStore } from '@/store/recommendationStore'
import { useWardrobeStore } from '@/store/wardrobeStore'
import { offerUndo } from '@/store/undoStore'
import type { ClothingCategory, ClothingItem, Occasion, Outfit, UserProfile } from '@/types'

// A trip being looked at or edited: a fresh plan or a saved trip. Tap a day to
// open it; each look there is a full outfit (Try another, swap a piece, save,
// rate, wear it), and a day can hold several looks. The pack list is whatever
// the looks use.

export interface DraftLook {
  id: string
  label: string
  note?: string
  day: number | null
  occasion: Occasion
  setting?: TripSetting
  time?: LookTime
  dress?: LookDress
  outfit: OutfitSuggestion | null
}

export interface TripDraft {
  /** Set once the trip is saved to the account; edits then save straight away. */
  savedId: string | null
  createdAt: string | null
  name: string
  destination: TripDestination
  startDate: string
  days: number
  weather: WeatherCondition
  extras: TripExtra[]
  notes?: Record<number, string>
  looks: DraftLook[]
  gaps: TripGap[]
  reminders: string[]
}

const CATEGORY_ORDER: ClothingCategory[] = ['tops', 'dresses', 'bottoms', 'outerwear', 'shoes', 'accessories']
const CATEGORY_LABEL: Record<ClothingCategory, string> = {
  tops: 'Tops', dresses: 'Dresses', bottoms: 'Bottoms', outerwear: 'Layers', shoes: 'Shoes', accessories: 'Bags & extras',
}
const ROLE: Record<ClothingCategory, OutfitItemResult['role']> = {
  tops: 'top', bottoms: 'bottom', dresses: 'dress', outerwear: 'outerwear', shoes: 'shoes', accessories: 'accessory',
}
const DRESSY: Occasion[] = ['date-night', 'special-event', 'formal']
const OCCASION_NAME: Partial<Record<Occasion, string>> = {
  casual: 'Daytime', 'date-night': 'Evening out', 'special-event': 'Function', gym: 'Active', work: 'Work', travel: 'Travel', formal: 'Formal',
}

/** What can be added to a day. */
const LOOK_KINDS: Array<{ label: string; occasion: Occasion; setting?: TripSetting | 'place' }> = [
  { label: 'Daytime', occasion: 'casual', setting: 'place' },
  { label: 'Evening out', occasion: 'date-night', setting: 'place' },
  { label: 'Function', occasion: 'special-event', setting: 'place' },
  { label: 'Active', occasion: 'gym', setting: 'active' },
  { label: 'Work', occasion: 'work', setting: 'place' },
  { label: 'Travel', occasion: 'travel' },
]

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

const COOLER: Record<WeatherCondition, WeatherCondition> = { hot: 'warm', warm: 'cool', cool: 'cold', cold: 'cold', rainy: 'rainy' }
function requestFor(look: Pick<DraftLook, 'occasion' | 'setting' | 'time' | 'dress'>, weather: WeatherCondition): StyleRequest {
  // "Dressed up" lifts a daytime look to an evening one; "relaxed" brings an evening look down.
  const occasion: Occasion = look.dress === 'dressy' && look.occasion === 'casual' ? 'date-night'
    : look.dress === 'relaxed' && look.occasion === 'date-night' ? 'casual'
    : look.occasion
  // Evenings and nights are cooler, so the look gets a layer.
  const evening = look.time === 'evening' || look.time === 'night'
  return { occasion, setting: look.setting, weather: evening ? COOLER[weather] : weather, mood: DRESSY.includes(occasion) ? 'confident' : 'relaxed' }
}

const TIME_LABEL: Record<LookTime, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' }
const DRESS_LABEL: Record<LookDress, string> = { relaxed: 'Relaxed', dressy: 'Dressed up' }
const BEACH_WORDS = /\b(beach|pool|swim|snorkel|boat|cruise|island|surf|shack|seaside|sea\b|yacht)/i

/** A saved look's pieces as an outfit the outfit screen can show. */
function outfitFromIds(look: { id: string; label: string; note?: string; occasion: Occasion; itemIds: string[] }, wardrobe: ClothingItem[], weather: WeatherCondition): OutfitSuggestion | null {
  const pieces = piecesFor(look.itemIds, wardrobe)
  if (!pieces.length) return null
  return {
    id: `trip-${look.id}-${pieces.map((item) => item.id).join('-')}`.slice(0, 200),
    name: look.note ?? look.label.replace(/^Day \d+:?\s*/, '') ?? 'Look',
    colourSubtitle: '',
    items: pieces.map((item) => ({ item, role: ROLE[item.category] })),
    whyItWorks: '',
    stylingTips: [],
    occasion: look.occasion,
    weather,
    mood: DRESSY.includes(look.occasion) ? 'confident' : 'relaxed',
    generatedAt: new Date().toISOString(),
    source: 'mock',
  }
}

export function draftFromPlan(plan: TripPlan, name: string, startDate: string): TripDraft {
  const { request } = plan
  return {
    savedId: null,
    createdAt: null,
    name,
    destination: request.destination,
    startDate,
    days: request.days,
    weather: request.weather,
    extras: request.extras,
    notes: request.notes,
    looks: plan.looks.map((look) => ({ id: newId(), label: look.label, note: look.note, day: look.day, occasion: look.occasion, setting: look.setting, outfit: look.outfit })),
    gaps: plan.gaps,
    reminders: plan.reminders,
  }
}

export function draftFromSaved(trip: SavedTrip, wardrobe: ClothingItem[]): TripDraft {
  return {
    savedId: trip.id,
    createdAt: trip.createdAt,
    name: trip.name,
    destination: trip.destination,
    startDate: trip.startDate,
    days: trip.days,
    weather: trip.weather,
    extras: trip.extras,
    notes: trip.notes,
    looks: trip.looks.map((look, index) => {
      const id = look.id ?? `look-${index}`
      return { id, label: look.label, note: look.note, day: look.day, occasion: look.occasion, setting: look.setting, time: look.time, dress: look.dress, outfit: outfitFromIds({ ...look, id }, wardrobe, trip.weather) }
    }),
    gaps: trip.gaps,
    reminders: trip.reminders,
  }
}

/** Every piece the looks use, once, in category order. */
export function packListOf(draft: TripDraft): ClothingItem[] {
  const packed = new Map<string, ClothingItem>()
  for (const look of draft.looks) for (const { item } of look.outfit?.items ?? []) packed.set(item.id, item)
  return [...packed.values()].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
}

export function draftToSaved(draft: TripDraft): Omit<SavedTrip, 'id' | 'createdAt'> {
  return {
    name: draft.name.trim().slice(0, MAX_TRIP_NAME) || DESTINATIONS[draft.destination].label,
    startDate: draft.startDate,
    days: draft.days,
    destination: draft.destination,
    weather: draft.weather,
    extras: draft.extras,
    notes: draft.notes,
    looks: draft.looks.map((look) => ({
      id: look.id,
      label: look.label,
      setting: look.setting,
      note: look.note,
      time: look.time,
      dress: look.dress,
      day: look.day,
      occasion: look.occasion,
      itemIds: look.outfit ? look.outfit.items.map(({ item }) => item.id) : [],
    })),
    packItemIds: packListOf(draft).map((item) => item.id),
    gaps: draft.gaps,
    reminders: draft.reminders,
  }
}

type DayKey = number | 'any'

interface TripViewProps {
  draft: TripDraft
  onChange: (draft: TripDraft) => void
  items: ClothingItem[]
  profile: UserProfile | null
  feedback: RecommendationFeedback[]
  userId: string
  onBack: () => void
  backLabel: string
  /** Shown for a trip not yet saved. */
  onSave?: (name: string) => Promise<boolean>
  actions: React.ReactNode
  /** Open straight on this day (Home's trip card). */
  initialDay?: number | null
}

export function TripView({ draft, onChange, items, profile, feedback, userId, onBack, backLabel, onSave, actions, initialDay = null }: TripViewProps) {
  const navigate = useNavigate()
  const [openDay, setOpenDay] = useState<DayKey | null>(initialDay)
  const packList = packListOf(draft)
  const today = localDateKey()
  const timing = tripTiming(draft, today)
  const madeLooks = draft.looks.filter((look) => look.outfit).length
  const dayKeys: DayKey[] = [...Array.from({ length: draft.days }, (_, index) => index + 1), ...(draft.looks.some((look) => look.day === null) ? ['any' as const] : [])]
  const looksFor = (key: DayKey) => draft.looks.filter((look) => (key === 'any' ? look.day === null : look.day === key))
  const dateOf = (key: DayKey) => (key === 'any' ? null : addDays(draft.startDate, key - 1))
  const shop = (search: string) => navigate('/discover', { state: { search } })

  if (openDay !== null) {
    return (
      <DayView
        dayKey={openDay}
        date={dateOf(openDay)}
        draft={draft}
        onChange={onChange}
        items={items}
        profile={profile}
        feedback={feedback}
        userId={userId}
        onBack={() => { setOpenDay(null); window.scrollTo({ top: 0 }) }}
      />
    )
  }

  const groups = CATEGORY_ORDER
    .map((category) => ({ category, items: packList.filter((item) => item.category === category) }))
    .filter((group) => group.items.length > 0)

  return (
    <div className="max-w-4xl">
      <button onClick={onBack} className="mb-6 flex items-center gap-2 text-sm font-medium text-text-muted transition-colors hover:text-text-primary">
        <ArrowLeft size={16} />
        {backLabel}
      </button>

      <header className="mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">{draft.name} · {dateRange(draft.startDate, draft.days)}</p>
        <h1 className="mt-2 font-display text-3xl lg:text-5xl font-medium leading-tight text-text-primary text-balance">
          Pack {packList.length} pieces, wear {madeLooks} looks
        </h1>
      </header>

      {onSave && <SaveTripPanel defaultName={draft.name} startDate={draft.startDate} onSave={onSave} />}

      <section aria-label="Day by day" className="mb-8">
        <h2 className="mb-4 font-serif text-xl text-text-primary">Day by day</h2>
        <ol className="grid gap-4 sm:grid-cols-2">
          {dayKeys.map((key) => {
            const looks = looksFor(key)
            const date = dateOf(key)
            const isToday = timing.kind === 'during' && key === timing.day
            const first = looks[0]
            const title = key === 'any' ? 'Any day' : first?.label.startsWith(`Day ${key}`) ? first.label : `Day ${key}`
            const notes = looks.map((look) => look.note).filter((note): note is string => Boolean(note))
            return (
              <li key={String(key)}>
                <button
                  type="button"
                  onClick={() => { setOpenDay(key); window.scrollTo({ top: 0 }) }}
                  className={clsx('group w-full rounded-3xl bg-surface p-4 text-left shadow-soft transition hover:shadow-lifted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow', isToday && 'ring-2 ring-butter-yellow')}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-text-primary">
                      {title}
                      {date && <span className="text-xs font-normal text-text-muted">{shortDate(date)}</span>}
                      {isToday && <span className="rounded-full bg-butter-yellow px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-dark-purple">Today</span>}
                    </span>
                    <ChevronRight size={16} className="flex-shrink-0 text-text-muted transition group-hover:translate-x-0.5" />
                  </span>
                  {notes.length > 0 && <span className="mt-1 block text-xs italic text-text-muted">{notes.join(' · ')}</span>}
                  {first?.outfit ? (
                    <span className="mt-3 flex flex-wrap gap-2">
                      {first.outfit.items.map(({ item }) => <span key={item.id} className="block w-16" title={item.name}><Thumb item={item} small /></span>)}
                    </span>
                  ) : (
                    <span className="mt-2 block text-xs text-text-muted">{looks.length ? 'Nothing packed suits this one yet. Tap to try again.' : 'No look yet. Tap to add one.'}</span>
                  )}
                  {looks.length > 1 && <span className="mt-2 block text-xs font-medium text-text-primary">+{looks.length - 1} more {looks.length - 1 === 1 ? 'look' : 'looks'}</span>}
                </button>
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

      {(draft.gaps.length > 0 || draft.reminders.length > 0) && (
        <section aria-label="Missing for this trip" className="mt-6 rounded-3xl border border-butter-yellow/40 bg-butter-yellow/10 p-5 sm:p-6">
          <h2 className="mb-3 font-serif text-xl text-text-primary">Missing for this trip</h2>
          <ul className="space-y-6">
            {draft.gaps.map((gap) => (
              <li key={gap.label}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-text-primary">{gap.label}</span>
                    <span className="block text-xs text-text-muted">{gap.why}</span>
                  </span>
                  <button type="button" onClick={() => shop(gap.search)} className="inline-flex items-center gap-1.5 rounded-full border border-text-primary/20 bg-surface px-3 py-1.5 text-xs font-medium text-text-primary hover:border-text-primary/50">
                    <ShoppingBag size={13} />
                    See more
                  </button>
                </div>
                <GapPicks search={gap.search} profile={profile} />
              </li>
            ))}
            {draft.reminders.map((reminder) => <li key={reminder} className="text-sm text-text-primary">Don’t forget: {reminder}</li>)}
          </ul>
        </section>
      )}

      <div className="mt-8 flex flex-wrap gap-3">{actions}</div>
    </div>
  )
}

function DayView({ dayKey, date, draft, onChange, items, profile, feedback, userId, onBack }: {
  dayKey: DayKey
  date: string | null
  draft: TripDraft
  onChange: (draft: TripDraft) => void
  items: ClothingItem[]
  profile: UserProfile | null
  feedback: RecommendationFeedback[]
  userId: string
  onBack: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState<(typeof LOOK_KINDS)[number] | null>(null)
  const [what, setWhat] = useState('')
  const [time, setTime] = useState<LookTime | null>(null)
  const [where, setWhere] = useState<'beach' | 'town' | null>(null)
  const [dress, setDress] = useState<LookDress | null>(null)
  const chooseKind = (next: (typeof LOOK_KINDS)[number]) => {
    setKind(next)
    setTime(next.occasion === 'date-night' ? 'evening' : null)
    setWhere(null)
    setDress(null)
  }
  const looks = draft.looks.filter((look) => (dayKey === 'any' ? look.day === null : look.day === dayKey))
  const notes = looks.map((look) => look.note).filter((note): note is string => Boolean(note))

  const setLook = (id: string, outfit: OutfitSuggestion | null) =>
    onChange({ ...draft, looks: draft.looks.map((look) => (look.id === id ? { ...look, outfit } : look)) })
  const removeLook = (id: string) => onChange({ ...draft, looks: draft.looks.filter((look) => look.id !== id) })

  const addLook = async (kind: (typeof LOOK_KINDS)[number]) => {
    setAdding(true)
    const note = what.trim().replace(/\s+/g, ' ').slice(0, MAX_NOTE) || undefined
    // Where it is beats the trip's place: a beach dinner on a city break.
    const setting: TripSetting | undefined = where === 'beach' || (note && BEACH_WORDS.test(note)) ? 'beach'
      : where === 'town' ? 'city'
      : kind.setting === 'place' ? draft.destination
      : kind.occasion === 'travel' && (draft.destination === 'beach' || draft.destination === 'cold') ? draft.destination
      : kind.setting
    const look: DraftLook = {
      id: newId(), label: kind.label, note, day: dayKey === 'any' ? null : dayKey, occasion: kind.occasion, setting,
      time: time ?? undefined, dress: dress ?? undefined, outfit: null,
    }
    // Pieces already packed first, so a new look adds as little as possible.
    const packedIds = new Set(packListOf(draft).map((item) => item.id))
    const packed = items.filter((item) => packedIds.has(item.id))
    try {
      const fromPacked = packed.length >= 3 ? await buildOutfitNow(requestFor(look, draft.weather), packed, profile, draft.looks.length, feedback) : null
      const result = fromPacked?.suggestion ? fromPacked : await buildOutfitNow(requestFor(look, draft.weather), items, profile, draft.looks.length, feedback)
      onChange({ ...draft, looks: [...draft.looks, { ...look, outfit: result.suggestion }] })
      setKind(null)
      setWhat('')
    } finally {
      setAdding(false)
    }
  }

  return (
    <div>
      <button onClick={onBack} className="mb-6 flex items-center gap-2 text-sm font-medium text-text-muted transition-colors hover:text-text-primary">
        <ArrowLeft size={16} />
        All days
      </button>
      <header className="mb-8 max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">{draft.name}</p>
        <h1 className="mt-2 font-display text-3xl lg:text-5xl font-medium leading-tight text-text-primary">
          {dayKey === 'any' ? 'Any day' : `Day ${dayKey}`}{date && <span className="text-text-muted"> · {shortDate(date)}</span>}
        </h1>
        {notes.length > 0 && <p className="mt-2 text-base italic text-text-muted">{notes.join(' · ')}</p>}
      </header>

      <div className="space-y-14">
        {looks.map((look, index) => (
          <section key={look.id} aria-label={look.label}>
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-text-primary/10 pb-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">
                Look {index + 1} · {look.note || look.label.replace(/^Day \d+:?\s*/, '') || OCCASION_NAME[look.occasion] || 'Daytime'}
                {look.time && ` · ${TIME_LABEL[look.time]}`}
                {look.dress && ` · ${DRESS_LABEL[look.dress]}`}
              </p>
              <button type="button" onClick={() => removeLook(look.id)} className="inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary">
                <Trash2 size={13} />
                Remove look
              </button>
            </div>
            <TripLookPanel look={look} weather={draft.weather} items={items} profile={profile} feedback={feedback} userId={userId} onOutfit={(outfit) => setLook(look.id, outfit)} />
          </section>
        ))}
      </div>

      <section aria-label="Add a look" className="mt-14 max-w-3xl rounded-3xl border border-dashed border-text-primary/20 p-5">
        <h2 className="flex items-center gap-2 font-serif text-xl text-text-primary"><Plus size={18} /> {looks.length ? 'Add another look' : 'Add a look'}</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {LOOK_KINDS.map((option) => (
            <Pick key={option.label} on={kind?.label === option.label} disabled={adding} onClick={() => chooseKind(option)}>{option.label}</Pick>
          ))}
        </div>
        {kind && (
          <form
            className="mt-5 space-y-4 border-t border-text-primary/10 pt-4"
            onSubmit={(event) => { event.preventDefault(); void addLook(kind) }}
          >
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-text-primary">What’s it for?</span>
              <input
                value={what}
                onChange={(event) => setWhat(event.target.value)}
                maxLength={MAX_NOTE}
                placeholder={WHAT_FOR[kind.label] ?? 'e.g. lunch with friends'}
                className="w-full rounded-2xl border border-text-primary/15 bg-surface px-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-text-primary/40 focus:outline-none"
              />
            </label>
            <Choice label="When?">
              {(Object.keys(TIME_LABEL) as LookTime[]).map((option) => (
                <Pick key={option} on={time === option} onClick={() => setTime(time === option ? null : option)}>{TIME_LABEL[option]}</Pick>
              ))}
            </Choice>
            {kind.occasion !== 'travel' && kind.occasion !== 'gym' && (
              <Choice label="Where?">
                <Pick on={where === 'beach'} onClick={() => setWhere(where === 'beach' ? null : 'beach')}>Beach or pool</Pick>
                <Pick on={where === 'town'} onClick={() => setWhere(where === 'town' ? null : 'town')}>In town</Pick>
              </Choice>
            )}
            {(kind.occasion === 'casual' || kind.occasion === 'date-night') && (
              <Choice label="How dressed up?">
                {(Object.keys(DRESS_LABEL) as LookDress[]).map((option) => (
                  <Pick key={option} on={dress === option} onClick={() => setDress(dress === option ? null : option)}>{DRESS_LABEL[option]}</Pick>
                ))}
              </Choice>
            )}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={adding}>{adding ? 'Putting a look together…' : 'Put the look together'}</Button>
              <button type="button" onClick={() => setKind(null)} className="text-sm text-text-muted hover:text-text-primary">Cancel</button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}

const WHAT_FOR: Record<string, string> = {
  Daytime: 'e.g. brunch by the water',
  'Evening out': 'e.g. sunset dinner at the beach shack',
  Function: 'e.g. sangeet at the hotel',
  Active: 'e.g. morning hike',
  Work: 'e.g. client lunch',
  Travel: 'e.g. evening flight home',
}

function Choice({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-sm font-medium text-text-primary">{label}</span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function Pick({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        'rounded-full border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50',
        on ? 'border-dark-purple bg-dark-purple text-butter-yellow shadow-soft' : 'border-text-primary/15 bg-surface text-text-primary hover:border-text-primary/40',
      )}
    >
      {children}
    </button>
  )
}

/** One look of a day, with everything What to wear offers. */
function TripLookPanel({ look, weather, items, profile, feedback, userId, onOutfit }: {
  look: DraftLook
  weather: WeatherCondition
  items: ClothingItem[]
  profile: UserProfile | null
  feedback: RecommendationFeedback[]
  userId: string
  onOutfit: (outfit: OutfitSuggestion | null) => void
}) {
  const { saveOutfit, isOutfitSaved, trashOutfit, restoreOutfit } = useOutfitStore()
  const [attempt, setAttempt] = useState(1)
  const [regenerating, setRegenerating] = useState(false)
  const [swappingId, setSwappingId] = useState<string | null>(null)
  const [swapNote, setSwapNote] = useState<string | null>(null)
  const [triedBySpot, setTriedBySpot] = useState<Partial<Record<OutfitItemResult['role'], string[]>>>({})
  const [, setSavedTick] = useState(0)
  const outfit = look.outfit
  const request = requestFor(look, weather)

  const signal = (kind: OutfitSignal, target: OutfitSuggestion, options: { swappedId?: string } = {}) => {
    if (!profile?.id) return
    const events = outfitSignalEvents(target.items.map(({ item }) => item), kind, { ...options, occasions: [target.occasion] })
    if (events.length) useRecommendationStore.getState().recordFeedbackBatch(profile.id, events)
  }

  const tryAnother = async () => {
    setRegenerating(true)
    setSwapNote(null)
    try {
      const avoid = outfit ? outfit.items.filter(({ role }) => role === 'top' || role === 'bottom' || role === 'dress').map(({ item }) => item.id) : []
      const result = await buildOutfitNow(request, items, profile, attempt, feedback, avoid)
      setAttempt((current) => current + 1)
      if (result.suggestion) onOutfit({ ...result.suggestion, name: look.note ?? result.suggestion.name })
      else setSwapNote('Nothing else in your Kloset suits this one.')
    } finally {
      setRegenerating(false)
    }
  }

  if (!outfit) {
    return (
      <div className="max-w-xl rounded-3xl bg-surface p-5 text-sm text-text-muted shadow-soft">
        <p>Nothing in your Kloset suits this look yet.</p>
        <Button variant="outline" className="mt-3" loading={regenerating} onClick={() => void tryAnother()}>Try again</Button>
        {swapNote && <p className="mt-2 text-xs">{swapNote}</p>}
      </div>
    )
  }

  const swap = async (itemId: string) => {
    if (swappingId) return
    const spot = outfit.items.find((result) => result.item.id === itemId)?.role
    if (!spot) return
    signal('swapped-piece', outfit, { swappedId: itemId })
    const tried = [...(triedBySpot[spot] ?? []), itemId]
    setSwappingId(itemId)
    setSwapNote(null)
    try {
      const swapped = await swapPiece(outfit, itemId, request, items, profile, feedback, tried.slice(0, -1))
      if (!swapped) {
        setSwapNote(`Nothing else in your Kloset goes here for this look.${tried.length > 1 ? ' Tap swap again to start over.' : ''}`)
        setTriedBySpot((current) => ({ ...current, [spot]: [] }))
        return
      }
      setTriedBySpot((current) => ({ ...current, [spot]: tried }))
      onOutfit({ ...swapped, name: outfit.name })
    } catch (error) {
      console.error('[trip] swap failed', error instanceof Error ? error.message : error)
      setSwapNote('That swap didn’t work. Try again.')
    } finally {
      setSwappingId(null)
    }
  }

  const save = () => {
    const saved: Outfit = {
      id: outfit.id,
      name: outfit.name,
      items: outfit.items.map((result) => ({ itemId: result.item.id, role: result.role })),
      occasion: outfit.occasion,
      weather: outfit.weather,
      mood: outfit.mood,
      stylingNotes: outfit.stylingTips.join(' '),
      whyItWorks: outfit.whyItWorks,
      generatedAt: outfit.generatedAt,
      isSaved: true,
      source: 'ai-mock',
    }
    saveOutfit(saved)
    setSavedTick((tick) => tick + 1)
    signal('saved-outfit', outfit)
  }
  const unsave = () => {
    trashOutfit(outfit.id)
    setSavedTick((tick) => tick + 1)
    offerUndo('Removed from saved outfits', () => { restoreOutfit(outfit.id); setSavedTick((tick) => tick + 1) })
  }
  const wear = () => {
    const now = new Date().toISOString()
    const today = now.slice(0, 10)
    const worn = outfit.items.map(({ item }) => item).filter((item) => item.lastWorn?.slice(0, 10) !== today)
    for (const item of worn) {
      const updated = { ...item, timesWorn: item.timesWorn + 1, lastWorn: now }
      useWardrobeStore.getState().updateItem(item.id, updated)
      if (profile?.id) saveItemDetails(profile.id, updated).catch((error) => console.error('[trip] wear save failed', error instanceof Error ? error.message : error))
    }
    onOutfit({
      ...outfit,
      items: outfit.items.map((result) => worn.some((item) => item.id === result.item.id) ? { ...result, item: { ...result.item, timesWorn: result.item.timesWorn + 1, lastWorn: now } } : result),
    })
    signal('worn-outfit', outfit)
  }

  return (
    <OutfitResult
      suggestion={outfit}
      onTryAnother={() => void tryAnother()}
      onSave={save}
      onUnsave={unsave}
      isSaved={isOutfitSaved(outfit.id)}
      isRegenerating={regenerating}
      userId={userId}
      profile={profile}
      wardrobe={items}
      onSwap={(itemId) => void swap(itemId)}
      onRemove={(itemId) => onOutfit({ ...outfit, items: outfit.items.filter((result) => result.item.id !== itemId) })}
      swappingId={swappingId}
      swapNote={swapNote}
      onWear={wear}
    />
  )
}

/** A few live shop finds for something the trip is missing. */
function GapPicks({ search, profile }: { search: string; profile: UserProfile | null }) {
  // One search per gap; results are cached on the server for 6 hours.
  const { items, loading, status } = useLiveProducts((page) => (page === 0 ? buildSearchQueries(profile, search, { category: 'all' }, 0).slice(0, 1) : []))
  const [broken, setBroken] = useState<Set<string>>(() => new Set())
  const shown = items.filter((item) => item.imageUrl && !broken.has(item.id)).slice(0, 4)
  if (status !== 'ok') return null
  if (loading && !shown.length) {
    return <div className="mt-3 flex gap-3" aria-hidden="true">{[0, 1, 2, 3].map((n) => <span key={n} className="h-28 w-24 animate-pulse rounded-2xl bg-text-primary/[0.06]" />)}</div>
  }
  if (!shown.length) return null
  return (
    <ul className="mt-3 flex gap-3 overflow-x-auto pb-1">
      {shown.map((item) => (
        <li key={item.id} className="w-24 flex-shrink-0">
          <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`View ${item.title} on ${item.retailer}`} className="block">
            <span className="block aspect-[4/5] overflow-hidden rounded-2xl bg-surface">
              <img
                src={smallImage(item.imageUrl, 240)}
                alt={item.title}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setBroken((current) => new Set(current).add(item.id))}
                className="h-full w-full object-cover"
              />
            </span>
            <span className="mt-1 block truncate text-[11px] text-text-primary" title={item.title}>{item.title}</span>
            {item.price && <span className="block text-[11px] text-text-muted">{item.price}</span>}
          </a>
        </li>
      ))}
    </ul>
  )
}

function SaveTripPanel({ defaultName, startDate, onSave }: { defaultName: string; startDate: string; onSave: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState(defaultName)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  if (state === 'saved') {
    return (
      <p className="mb-8 flex items-center gap-2 rounded-3xl bg-surface p-5 text-sm text-text-primary shadow-soft">
        <Check size={16} className="flex-shrink-0" />
        Saved. Each day’s look will be on Home from {shortDate(startDate)}, and changes you make now are kept.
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
