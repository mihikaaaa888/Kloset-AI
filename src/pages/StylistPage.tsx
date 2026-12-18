import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Shirt, Check, Compass, Plus, Sparkles, Luggage } from 'lucide-react'
import { HangerIcon } from '@/components/ui/HangerIcon'
import { clsx } from 'clsx'

import { StyleRequestForm } from '@/components/stylist/StyleRequestForm'
import { OutfitResult } from '@/components/stylist/OutfitResult'
import { AddItemModal } from '@/components/wardrobe/AddItemModal'
import { updateItem as saveItemDetails } from '@/lib/wardrobeService'
import { useAuth } from '@/contexts/AuthContext'
import { StylistChat } from '@/components/stylist/StylistChat'
import { TripPlanner } from '@/components/stylist/TripPlanner'
import { ChatHistory } from '@/components/stylist/ChatHistory'
import { Button } from '@/components/ui/Button'
import { generateOutfit, swapPiece } from '@/lib/stylist'
import { useWardrobeStore } from '@/store/wardrobeStore'
import { useUserStore } from '@/store/userStore'
import { useOutfitStore } from '@/store/outfitStore'
import { offerUndo } from '@/store/undoStore'
import { useRecommendationStore } from '@/store/recommendationStore'
import { outfitSignalEvents, type OutfitSignal } from '@/lib/recommendationFeedback'
import { useItemImage } from '@/hooks/useItemImage'
import { useSampleKloset } from '@/hooks/useSampleKloset'
import { colourNameToHex, isLightColour } from '@/lib/colourUtils'
import type { StyleRequest, OutfitSuggestion } from '@/lib/stylist'
import type { ClothingItem, OutfitItem, Outfit } from '@/types'

type StylistMode = 'wardrobe' | 'item' | 'trip' | 'chat'
/** Try another this soon after a look appears (and without a rating) counts as skipping it. */
const QUICK_SKIP_MS = 4000

// When Try another can only repeat a look, the wardrobe has run out of looks
// for the occasion: say so, and name what would open up more (searched in Shop).
const MORE_LOOKS_WITH: Record<StyleRequest['occasion'], { pieces: string; search: string }> = {
  formal: { pieces: 'A blazer, tailored trousers or heels', search: 'blazer' },
  work: { pieces: 'Tailored trousers, a crisp shirt or a blazer', search: 'tailored trousers' },
  'date-night': { pieces: 'A dress, a skirt or heels', search: 'midi dress' },
  'special-event': { pieces: 'A dress, heels or a statement piece', search: 'party dress' },
  casual: { pieces: 'A few easy basics like jeans, tees or sneakers', search: 'basic tee' },
  weekend: { pieces: 'A few easy basics like jeans, tees or sneakers', search: 'basic tee' },
  travel: { pieces: 'Comfortable layers, easy trousers or flat shoes', search: 'travel trousers' },
  gym: { pieces: 'Some activewear', search: 'activewear' },
}
const OCCASION_WORD: Record<StyleRequest['occasion'], string> = {
  formal: 'formal', work: 'work', 'date-night': 'date-night', 'special-event': 'special-event',
  casual: 'casual', weekend: 'casual', travel: 'travel-day', gym: 'gym',
}
// A look's main pieces: the bag or jewellery changing alone doesn't make a new look.
const lookKey = (look: OutfitSuggestion) => look.items.filter(({ role }) => role !== 'accessory').map(({ item }) => item.id).sort().join('|')
type PageState = 'mode-select' | 'item-pick' | 'form' | 'loading' | 'result'

// Each section has its own address, so Back moves between them and other pages can link
// straight in: /stylist is Kaia, ?mode=outfit is What to wear, ?mode=piece is Style a piece.
const MODE_PARAM: Record<StylistMode, string | null> = { chat: null, wardrobe: 'outfit', item: 'piece', trip: 'trip' }
const modeFromParam = (param: string | null): StylistMode => param === 'outfit' ? 'wardrobe' : param === 'piece' ? 'item' : param === 'trip' ? 'trip' : 'chat'

const SECTIONS: { id: StylistMode; label: string; short?: string; hint: string }[] = [
  { id: 'chat', label: 'Ask Kaia', hint: 'Your personal stylist' },
  { id: 'wardrobe', label: 'What to wear', hint: 'An outfit from your Kloset' },
  { id: 'item', label: 'Style a piece', hint: 'Build a look around one item' },
  { id: 'trip', label: 'Pack for a trip', short: 'Trip', hint: 'A capsule for every day away' },
]

export function StylistPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const navState = (location.state ?? {}) as { mode?: StylistMode; itemId?: string; outfitItemIds?: string[]; initialPrompt?: string }
  const [searchParams, setSearchParams] = useSearchParams()

  const items = useWardrobeStore((s) => s.items)
  const profile = useUserStore((s) => s.profile)
  const feedback = useRecommendationStore((state) => profile?.id ? state.feedbackByUser[profile.id] ?? [] : [])
  const { saveOutfit, isOutfitSaved, savedOutfits, trashOutfit, restoreOutfit } = useOutfitStore()

  // Kaia is the first and default section. A link may still ask for another one
  // (in the address, or in navigation state from older callers).
  const mode = navState.mode ?? modeFromParam(searchParams.get('mode'))
  const [pageState, setPageState] = useState<PageState>(() => {
    if (mode === 'chat') return 'mode-select'
    if (mode === 'item') return 'item-pick'
    return 'form'
  })
  const [pinnedItem, setPinnedItem] = useState<ClothingItem | null>(() => {
    if (navState.itemId) return items.find((i) => i.id === navState.itemId) ?? null
    return null
  })
  const [currentRequest, setCurrentRequest] = useState<StyleRequest | null>(null)
  const [suggestion, setSuggestion] = useState<OutfitSuggestion | null>(null)
  // When the look on screen first appeared: Try another within a few seconds
  // of it, without a rating, counts as a quick skip.
  const shownAt = useRef(0)
  useEffect(() => { shownAt.current = Date.now() }, [suggestion?.id])
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [isSaved, setIsSaved] = useState(false)
  const [formStep, setFormStep] = useState(1)

  // If navigated with a specific item, skip item-pick and go to form
  useEffect(() => {
    if (navState.mode === 'item' && navState.itemId) {
      const found = items.find((i) => i.id === navState.itemId)
      if (found) {
        setPinnedItem(found)
        setPageState('form')
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const resetFor = (m: StylistMode) => {
    setSuggestion(null)
    setError(null)
    setPinnedItem(null)
    setAttempt(0)
    setFormStep(1)
    if (m === 'chat') setPageState('mode-select')
    else if (m === 'item') setPageState('item-pick')
    else setPageState('form')
  }

  // Switching section is a navigation (so Back returns); a fresh section starts clean.
  const selectMode = (m: StylistMode) => {
    if (m === mode && !navState.mode) return
    const param = MODE_PARAM[m]
    setSearchParams(param ? { mode: param } : {}, { state: null })
  }
  const lastMode = useRef(mode)
  useEffect(() => {
    if (lastMode.current === mode) return
    lastMode.current = mode
    resetFor(mode)
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps

  const runGeneration = async (request: StyleRequest, currentAttempt: number, avoidItemIds: string[] = []) => {
    setPageState('loading')
    setError(null)
    setIsSaved(false)
    try {
      const result = await generateOutfit(request, items, profile, currentAttempt, pinnedItem ?? undefined, feedback, avoidItemIds, savedOutfits)
      if (result.suggestion) {
        const key = lookKey(result.suggestion)
        if (seenLooks.current.has(key)) {
          console.log('[stylist] out of new looks', { occasion: request.occasion, looksShown: seenLooks.current.size })
          setOutOfLooks(true)
        }
        seenLooks.current.add(key)
        setSuggestion(result.suggestion)
        recentLooks.current = [...recentLooks.current, result.suggestion.items.map(({ item }) => item.id)].slice(-LOOKS_TO_REST)
        setTriedBySpot({})
        setSwapNote(null)
        setPageState('result')
        setIsSaved(isOutfitSaved(result.suggestion.id))
      } else {
        setError(result.error ?? 'Could not generate an outfit. Try adjusting your wardrobe.')
        setPageState('form')
      }
    } catch {
      setError('Something went wrong. Please try again.')
      setPageState('form')
    }
  }

  // The looks shown since this request started (last few). Try another rests
  // all of their pieces, not just the ones on screen, so shuffling moves
  // through the whole Kloset instead of bouncing back to a couple of liked pieces.
  const recentLooks = useRef<string[][]>([])
  const LOOKS_TO_REST = 5
  // Every look shown for this request, and whether Try another has started repeating them.
  const seenLooks = useRef(new Set<string>())
  const [outOfLooks, setOutOfLooks] = useState(false)

  const handleFormSubmit = (request: StyleRequest) => {
    recentLooks.current = []
    seenLooks.current = new Set()
    setOutOfLooks(false)
    setCurrentRequest(request)
    // Give each fresh outfit request its own deterministic rotation seed;
    // Try Another increments from it without resetting to the same first picks.
    const initialAttempt = Math.floor(Math.random() * 1_000_000)
    setAttempt(initialAttempt)
    runGeneration(request, initialAttempt)
  }

  // What people do with a look teaches Kloset too (see outfitSignalEvents).
  const recordOutfitSignal = (signal: OutfitSignal, look: OutfitSuggestion, options: { swappedId?: string } = {}) => {
    if (!profile?.id) return
    const events = outfitSignalEvents(look.items.map(({ item }) => item), signal, { ...options, occasions: [look.occasion] })
    if (!events.length) return
    console.log('[stylist] outfit signal', { signal, pieces: events.length, occasion: look.occasion })
    useRecommendationStore.getState().recordFeedbackBatch(profile.id, events)
  }
  const isRated = (look: OutfitSuggestion) => {
    const combinationId = look.items.map(({ item }) => item.id).sort().join('|')
    return feedback.some((event) => event.source === 'stylist-outfit' && event.combinationId === combinationId)
  }

  // Swapping one piece: the rest stay, and pieces already swapped out of that
  // spot don't come back while this look is on screen.
  const [swappingId, setSwappingId] = useState<string | null>(null)
  const [swapNote, setSwapNote] = useState<string | null>(null)
  const [triedBySpot, setTriedBySpot] = useState<Record<string, string[]>>({})
  const handleSwap = async (itemId: string) => {
    if (!suggestion || !currentRequest || swappingId) return
    const spot = suggestion.items.find((result) => result.item.id === itemId)?.role
    if (!spot) return
    if (pinnedItem?.id === itemId) { setSwapNote('That\'s the piece you\'re styling. Swap the others, or pick a new starting piece.'); return }
    recordOutfitSignal('swapped-piece', suggestion, { swappedId: itemId })
    const tried = [...(triedBySpot[spot] ?? []), itemId]
    setSwappingId(itemId)
    setSwapNote(null)
    try {
      const swapped = await swapPiece(suggestion, itemId, currentRequest, items, profile, feedback, tried.slice(0, -1))
      if (!swapped) {
        setSwapNote(`Nothing else in your Kloset goes here for this look.${tried.length > 1 ? ' Tap swap again to start over.' : ''}`)
        setTriedBySpot((current) => ({ ...current, [spot]: [] }))
        return
      }
      setTriedBySpot((current) => ({ ...current, [spot]: tried }))
      setSuggestion(swapped)
      setIsSaved(isOutfitSaved(swapped.id))
    } catch (swapError) {
      console.error('[stylist] swap failed', swapError)
      setSwapNote('That swap didn\'t work. Try again.')
    } finally {
      setSwappingId(null)
    }
  }
  // Editing a piece from the outfit: saved to the Kloset, and the outfit on
  // screen shows the new details straight away.
  const { user } = useAuth()
  const [editingItem, setEditingItem] = useState<ClothingItem | undefined>(undefined)
  const handleEditSave = (edited: ClothingItem) => {
    useWardrobeStore.getState().updateItem(edited.id, edited)
    if (user) saveItemDetails(user.id, edited).catch((saveError) => console.error('[stylist] edit save failed', saveError))
    setSuggestion((current) => current && {
      ...current,
      items: current.items.map((result) => result.item.id === edited.id ? { ...result, item: edited } : result),
    })
    setEditingItem(undefined)
  }

  const handleRemovePiece = (itemId: string) => {
    if (!suggestion) return
    setSuggestion({ ...suggestion, id: crypto.randomUUID(), items: suggestion.items.filter((result) => result.item.id !== itemId) })
    setIsSaved(false)
  }

  // The detected weather was wrong (or couldn't be read): dress for the weather they pick.
  const handleChangeWeather = (weather: StyleRequest['weather']) => {
    if (!currentRequest) return
    const request = { ...currentRequest, weather }
    seenLooks.current = new Set()
    setOutOfLooks(false)
    console.log('[stylist] weather changed', { from: currentRequest.weather, to: weather })
    setCurrentRequest(request)
    const next = attempt + 1
    setAttempt(next)
    runGeneration(request, next)
  }

  const handleTryAnother = () => {
    if (!currentRequest) return
    if (suggestion && Date.now() - shownAt.current < QUICK_SKIP_MS && !isRated(suggestion)) recordOutfitSignal('skipped-outfit', suggestion)
    const next = attempt + 1
    setAttempt(next)
    // A whole new outfit: pieces from the last few looks sit out where something else can stand in.
    const resting = [...new Set([...recentLooks.current.flat(), ...(suggestion?.items.map(({ item }) => item.id) ?? [])])]
    runGeneration(currentRequest, next, resting)
  }

  const handleSave = () => {
    if (!suggestion) return
    const outfitItems: OutfitItem[] = suggestion.items.map((r) => ({ itemId: r.item.id, role: r.role }))
    const outfit: Outfit = {
      id: suggestion.id,
      name: suggestion.name,
      items: outfitItems,
      occasion: suggestion.occasion,
      weather: suggestion.weather,
      mood: suggestion.mood,
      stylingNotes: suggestion.stylingTips.join(' '),
      whyItWorks: suggestion.whyItWorks,
      generatedAt: suggestion.generatedAt,
      isSaved: true,
      source: 'ai-mock',
    }
    saveOutfit(outfit)
    setIsSaved(true)
    recordOutfitSignal('saved-outfit', suggestion)
  }

  // Wearing the look: each piece's wear count and last-worn date go up (the
  // engine rests recently worn pieces), and the look counts as liked.
  const handleWear = () => {
    if (!suggestion) return
    const now = new Date().toISOString()
    const today = now.slice(0, 10)
    const worn = suggestion.items.map(({ item }) => item).filter((item) => item.lastWorn?.slice(0, 10) !== today)
    for (const item of worn) {
      const updated = { ...item, timesWorn: item.timesWorn + 1, lastWorn: now }
      useWardrobeStore.getState().updateItem(item.id, updated)
      if (user) saveItemDetails(user.id, updated).catch((wearError) => console.error('[stylist] wear save failed', wearError))
    }
    setSuggestion((current) => current && {
      ...current,
      items: current.items.map((result) => worn.some((item) => item.id === result.item.id)
        ? { ...result, item: { ...result.item, timesWorn: result.item.timesWorn + 1, lastWorn: now } }
        : result),
    })
    recordOutfitSignal('worn-outfit', suggestion)
  }

  // Tapping Saved again: out of saved outfits and into the recycle bin (kept
  // 30 days), with Undo right away.
  const handleUnsave = () => {
    if (!suggestion) return
    const id = suggestion.id
    trashOutfit(id)
    setIsSaved(false)
    offerUndo('Removed from saved outfits', () => { restoreOutfit(id); setIsSaved(true) })
  }

  const resetToForm = () => {
    if (mode === 'item') {
      setPinnedItem(null)
      setPageState('item-pick')
      setSuggestion(null)
      setError(null)
      return
    }
    setPageState('form')
    setSuggestion(null)
    setError(null)
  }

  const isEmpty = items.length < 2

  return (
    <div className="min-h-[100dvh] bg-warm-cream pt-16 lg:pt-20">
      <div className="mx-auto w-full max-w-[1440px] lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">

        {/* ── Side rail (desktop): the sections, Kaia first, then her past chats ── */}
        <aside className="hidden lg:flex sticky top-20 h-[calc(100dvh-5rem)] flex-col border-r border-text-primary/10 px-5 py-8">
          <SectionNav mode={mode} onSelect={selectMode} />
          {mode === 'chat' && (
            <div className="mt-8 flex min-h-0 flex-1 flex-col border-t border-text-primary/10 pt-6">
              <ChatHistory className="min-h-0 flex-1" />
            </div>
          )}
        </aside>

        <main className={clsx(
          'min-w-0 px-4 sm:px-6 lg:px-12 pt-6 lg:pt-10',
          mode === 'chat' ? 'flex min-h-[calc(100dvh-4rem)] lg:min-h-[calc(100dvh-5rem)] flex-col pb-0' : 'pb-28 md:pb-16'
        )}>
          {/* ── Section switcher (phone and tablet) ── */}
          <SectionTabs mode={mode} onSelect={selectMode} />

          {/* ── Kaia ── */}
          {mode === 'chat' && (
            <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
              <StylistChat
                initialPrompt={navState.initialPrompt}
                initialImageItemIds={navState.outfitItemIds}
                onWhatToWear={() => selectMode('wardrobe')}
              />
            </div>
          )}

          {/* ── Pack for a trip ── */}
          {mode === 'trip' && (
            isEmpty
              ? <EmptyWardrobeState onGoToWardrobe={() => navigate('/wardrobe')} onBrowse={() => navigate('/discover')} />
              : <TripPlanner items={items} profile={profile} feedback={feedback} />
          )}

          {/* ── What to wear / Style a piece ── */}
          {mode !== 'chat' && mode !== 'trip' && (
            <>
              {pageState === 'result' ? (
                <button
                  onClick={resetToForm}
                  className="mb-6 flex items-center gap-2 text-sm font-medium text-text-muted transition-colors hover:text-text-primary"
                >
                  <ArrowLeft size={16} />
                  New request
                </button>
              ) : (
                <header className="mb-8 max-w-3xl">
                  {mode === 'item' && pinnedItem && pageState === 'form' ? (
                    <PinnedItemBanner item={pinnedItem} onClear={() => { setPinnedItem(null); setPageState('item-pick') }} />
                  ) : (
                    <>
                      <h1 className="font-display text-3xl lg:text-5xl font-medium leading-tight text-text-primary text-balance">
                        {mode === 'item' ? 'Pick a piece to style' : 'What are you dressing for?'}
                      </h1>
                      <p className="mt-3 text-base leading-relaxed text-text-muted">
                        {mode === 'item'
                          ? 'Choose anything from your Kloset and we’ll build a full look around it.'
                          : formStep === 1 ? 'Two quick questions, then an outfit from your own Kloset.' : 'Last one.'}
                      </p>
                    </>
                  )}
                </header>
              )}

              {isEmpty && <EmptyWardrobeState onGoToWardrobe={() => navigate('/wardrobe')} onBrowse={() => navigate('/discover')} />}

              {error && !isEmpty && (
                <div className="mb-6 max-w-3xl rounded-2xl border border-red-100 bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-400">{error}</div>
              )}

              {!isEmpty && mode === 'item' && pageState === 'item-pick' && (
                <ItemPicker
                  items={items}
                  onSelect={(item) => {
                    setPinnedItem(item)
                    setPageState('form')
                  }}
                />
              )}

              {!isEmpty && pageState === 'form' && (mode === 'wardrobe' || (mode === 'item' && pinnedItem)) && (
                <div className="max-w-3xl">
                  <StyleRequestForm onSubmit={handleFormSubmit} isLoading={false} onStepChange={setFormStep} />
                </div>
              )}

              {pageState === 'loading' && <LoadingState occasion={currentRequest?.occasion} />}

              {pageState === 'result' && suggestion && (
                <>
                  {mode === 'item' && pinnedItem && (
                    <div className="mb-4 flex items-center gap-2 text-xs text-text-muted">
                      <HangerIcon size={12} className="text-text-primary/40" />
                      Styled around <span className="font-medium text-text-primary">{pinnedItem.name}</span>
                    </div>
                  )}
                  <OutfitResult
                    suggestion={suggestion}
                    onTryAnother={handleTryAnother}
                    onSave={handleSave}
                    onUnsave={handleUnsave}
                    isSaved={isSaved}
                    isRegenerating={false}
                    userId={profile?.id ?? 'guest'}
                    profile={profile}
                    wardrobe={items}
                    onSwap={handleSwap}
                    onWear={handleWear}
                    outOfLooks={outOfLooks && currentRequest ? {
                      text: `That's every ${OCCASION_WORD[currentRequest.occasion]} look your Kloset can make right now (${seenLooks.current.size === 1 ? 'just this one' : `${seenLooks.current.size} looks`}). ${MORE_LOOKS_WITH[currentRequest.occasion].pieces} would open up more.`,
                      shopLabel: `Shop ${MORE_LOOKS_WITH[currentRequest.occasion].search}`,
                      onShop: () => navigate('/discover', { state: { search: MORE_LOOKS_WITH[currentRequest.occasion].search } }),
                    } : null}
                    onRemove={handleRemovePiece}
                    onEdit={setEditingItem}
                    onChangeWeather={handleChangeWeather}
                    swappingId={swappingId}
                    swapNote={swapNote}
                  />
                </>
              )}
            </>
          )}
        </main>
      </div>
      {editingItem && (
        <AddItemModal
          key={editingItem.id}
          open
          onClose={() => setEditingItem(undefined)}
          onSave={handleEditSave}
          editItem={editingItem}
        />
      )}
    </div>
  )
}

// ─── Section navigation ───────────────────────────────────────────────────────

// Desktop rail. Kaia leads as a filled forest card; the other two are quieter rows.
function SectionNav({ mode, onSelect }: { mode: StylistMode; onSelect: (m: StylistMode) => void }) {
  const [kaia, ...rest] = SECTIONS
  const kaiaOn = mode === 'chat'
  return (
    <nav aria-label="Stylist sections" className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => onSelect(kaia.id)}
        aria-current={kaiaOn ? 'page' : undefined}
        className={clsx(
          'group mb-4 flex items-center gap-3 rounded-2xl p-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow focus-visible:ring-offset-2 focus-visible:ring-offset-warm-cream active:scale-[0.98]',
          kaiaOn ? 'bg-butter-yellow text-warm-cream shadow-soft' : 'bg-butter-yellow/10 text-text-primary hover:bg-butter-yellow/15'
        )}
      >
        <span className={clsx('flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full', kaiaOn ? 'bg-warm-cream/15' : 'bg-butter-yellow text-warm-cream')}>
          <HangerIcon size={18} />
        </span>
        <span className="min-w-0">
          <span className="block text-base font-semibold leading-tight">{kaia.label}</span>
          <span className={clsx('block text-xs', kaiaOn ? 'text-warm-cream/80' : 'text-text-muted')}>{kaia.hint}</span>
        </span>
      </button>
      {rest.map((section) => {
        const on = mode === section.id
        const Icon = section.id === 'wardrobe' ? Sparkles : section.id === 'trip' ? Luggage : Shirt
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => onSelect(section.id)}
            aria-current={on ? 'page' : undefined}
            className={clsx(
              'flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow',
              on ? 'bg-text-primary/[0.06] text-text-primary' : 'text-text-muted hover:bg-text-primary/[0.04] hover:text-text-primary'
            )}
          >
            <Icon size={17} strokeWidth={1.5} className="flex-shrink-0" />
            <span className="min-w-0">
              <span className={clsx('block text-sm leading-tight', on && 'font-medium')}>{section.label}</span>
              <span className="block truncate text-xs text-text-muted">{section.hint}</span>
            </span>
          </button>
        )
      })}
    </nav>
  )
}

// Phone and tablet: one segmented row, Kaia first and filled when she's open.
function SectionTabs({ mode, onSelect }: { mode: StylistMode; onSelect: (m: StylistMode) => void }) {
  return (
    <nav aria-label="Stylist sections" className="mb-6 grid grid-cols-4 gap-1 rounded-full bg-text-primary/[0.05] p-1 lg:hidden">
      {SECTIONS.map((section) => {
        const on = mode === section.id
        const isKaia = section.id === 'chat'
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => onSelect(section.id)}
            aria-current={on ? 'page' : undefined}
            className={clsx(
              'flex min-h-10 items-center justify-center gap-1.5 rounded-full px-2 text-xs sm:text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow',
              on
                ? isKaia ? 'bg-butter-yellow font-semibold text-warm-cream shadow-soft' : 'bg-surface font-medium text-text-primary shadow-soft'
                : isKaia ? 'font-semibold text-butter-yellow' : 'text-text-muted hover:text-text-primary'
            )}
          >
            {isKaia && <HangerIcon size={14} />}
            {section.short ?? section.label}
          </button>
        )
      })}
    </nav>
  )
}

// ─── Item picker ──────────────────────────────────────────────────────────────

function ItemPicker({ items, onSelect }: { items: ClothingItem[]; onSelect: (item: ClothingItem) => void }) {
  const [activeCategory, setActiveCategory] = useState<string>('all')

  const categories = ['all', ...Array.from(new Set(items.map((i) => i.category)))]
  const filtered = activeCategory === 'all' ? items : items.filter((i) => i.category === activeCategory)

  return (
    <div>
      {/* Category filter */}
      <div className="flex gap-6 mb-5 overflow-x-auto no-scrollbar pb-1">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={clsx('text-tab flex-shrink-0', activeCategory === cat && 'text-tab-active')}
          >
            {cat === 'all' ? 'All' : cat === 'outerwear' ? 'Woolens' : cat.charAt(0).toUpperCase() + cat.slice(1)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 mb-6">
        {filtered.map((item) => (
          <ItemPickCard
            key={item.id}
            item={item}
            selected={false}
            onClick={() => onSelect(item)}
          />
        ))}
      </div>
    </div>
  )
}

function ItemPickCard({ item, selected, onClick }: { item: ClothingItem; selected: boolean; onClick: () => void }) {
  const imageUrl = useItemImage(item)
  const bgHex = item.colour[0] ? colourNameToHex(item.colour[0]) : '#EDE9E2'
  const isLight = isLightColour(bgHex)

  return (
    <button
      onClick={onClick}
      className={clsx(
        'relative rounded-2xl overflow-hidden aspect-[3/4] transition-all duration-200',
        selected
          ? 'ring-2 ring-butter-yellow ring-offset-2 shadow-medium'
          : 'ring-1 ring-text-primary/10 hover:ring-text-primary/30 hover:shadow-soft'
      )}
    >
      {imageUrl ? (
        <img src={imageUrl} alt={item.name} className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center" style={{ backgroundColor: bgHex }}>
          <Shirt size={28} className={isLight ? 'text-text-primary opacity-30' : 'text-white opacity-40'} />
        </div>
      )}
      {selected && (
        <div className="absolute inset-0 bg-text-primary/20 flex items-center justify-center">
          <div className="w-7 h-7 rounded-full bg-dark-purple flex items-center justify-center">
            <Check size={14} className="text-butter-yellow" />
          </div>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-2.5 py-2">
        <p className="text-white text-2xs font-medium truncate">{item.name}</p>
      </div>
    </button>
  )
}

// ─── Pinned item banner ───────────────────────────────────────────────────────

function PinnedItemBanner({ item, onClear }: { item: ClothingItem; onClear: () => void }) {
  const imageUrl = useItemImage(item)

  return (
    <div className="flex items-center gap-4 p-4 rounded-2xl bg-text-primary/5 border border-text-primary/10 mb-6">
      <div className="w-16 h-20 rounded-xl overflow-hidden flex-shrink-0 bg-text-primary/10">
        {imageUrl ? (
          <img src={imageUrl} alt={item.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Shirt size={20} className="text-text-primary/30" />
          </div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-2xs text-text-muted uppercase tracking-widest mb-0.5">Building around</p>
        <p className="text-sm font-semibold text-text-primary truncate">{item.name}</p>
        <p className="text-xs text-text-muted mt-0.5">{item.category === 'outerwear' ? 'Woolens' : item.category} · {item.colour.join(', ')}</p>
      </div>
      <button onClick={onClear} aria-label="Choose a different item" title="Choose a different item" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-text-primary/5 hover:text-text-primary transition-colors"><ArrowLeft size={17} strokeWidth={1.5} /></button>
    </div>
  )
}

// ─── Empty wardrobe ───────────────────────────────────────────────────────────

// A new Kloset can still try an outfit: load a few sample basics (removable
// from Profile), add their own pieces, or browse Shop for ideas.
function EmptyWardrobeState({ onGoToWardrobe, onBrowse }: { onGoToWardrobe: () => void; onBrowse: () => void }) {
  const sampleKloset = useSampleKloset()
  return (
    <div className="py-16 flex flex-col items-center text-center">
      <div className="w-20 h-20 rounded-3xl bg-text-primary/8 flex items-center justify-center mb-5">
        <Shirt size={32} className="text-text-primary/40" />
      </div>
      <h2 className="font-display text-2xl font-medium text-text-primary mb-2">
        Let’s put together your first outfit
      </h2>
      <p className="text-text-muted text-base max-w-sm leading-relaxed mb-8">
        Start with a few sample basics picked for your style, or add your own pieces. You can remove the samples any time in Profile.
      </p>
      <div className="flex flex-col items-center gap-3">
        <Button size="lg" onClick={() => void sampleKloset.load()} className="gap-2">
          <HangerIcon size={16} />
          Use a sample Kloset
        </Button>
        <Button variant="outline" size="md" onClick={onGoToWardrobe} className="gap-2">
          <Plus size={15} />
          Add my own pieces
        </Button>
        <button onClick={onBrowse} className="mt-1 inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text-primary">
          <Compass size={14} /> Browse inspiration
        </button>
      </div>
    </div>
  )
}

// ─── Loading ──────────────────────────────────────────────────────────────────

const LOADING_PHRASES = [
  'Curating your look…',
  'Checking colour harmony…',
  'Considering the occasion…',
  'Pulling pieces together…',
  'Finishing the edit…',
]

function LoadingState({ occasion }: { occasion?: string }) {
  return (
    <div className="py-20 flex flex-col items-center text-center">
      <div className="relative w-20 h-20 mb-8">
        <div className="absolute inset-0 rounded-full border-2 border-text-primary/10 animate-ping opacity-30" />
        <div className="absolute inset-2 rounded-full border-2 border-text-primary/10 animate-ping opacity-20" style={{ animationDelay: '150ms' }} />
        <div className="w-20 h-20 rounded-full bg-dark-purple flex items-center justify-center">
          <HangerIcon size={28} className="text-butter-yellow animate-pulse" />
        </div>
      </div>
      <p className="font-display text-xl text-text-primary mb-2">
        Styling your {occasion ? <strong>{occasion}</strong> : ''} look
      </p>
      <p className="text-text-muted text-sm animate-pulse">
        {LOADING_PHRASES[Math.floor(Math.random() * LOADING_PHRASES.length)]}
      </p>
      <div className="flex gap-1.5 mt-8">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="w-1.5 h-1.5 rounded-full bg-text-primary/30 animate-pulse"
            style={{ animationDelay: `${i * 200}ms` }}
          />
        ))}
      </div>
    </div>
  )
}
