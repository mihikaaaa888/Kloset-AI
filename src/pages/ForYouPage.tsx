import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { Heart, RotateCcw, Shirt, ThumbsDown } from 'lucide-react'
import { buildDiscoverQueries, buildExploreQueries, buildHunchQueries, filterForUser, pluralPiece, type DiscoverQuery, type TasteHunch } from '@/lib/discoverFeed'
import { fetchLiveProducts, useLiveProducts, type LiveProduct } from '@/lib/liveShop'
import { learnTasteProfile, scoreRecommendationFeedback, traitsFromWardrobe, type RecommendationFeedback, type RecommendationTraits } from '@/lib/recommendationFeedback'
import { useRecommendationStore } from '@/store/recommendationStore'
import { useUserStore } from '@/store/userStore'
import { useWardrobeStore } from '@/store/wardrobeStore'
import { useItemImage } from '@/hooks/useItemImage'
import type { ClothingCategory, ClothingItem } from '@/types'

type ForYouCard =
  | { kind: 'shop'; id: string; category: ClothingCategory; item: LiveProduct; note?: string }
  | { kind: 'pairing'; id: string; category: 'pairing'; items: ClothingItem[]; traits: RecommendationTraits }

const CARD_CATEGORIES: ClothingCategory[] = ['tops', 'bottoms', 'dresses', 'shoes', 'outerwear', 'accessories']

// Shop cards are live finds; their ids match the Shop feed's ("web:<url>"), so a
// swipe here and a heart there count as the same piece.
function diverseShopCards(items: LiveProduct[]): ForYouCard[] {
  const byCategory = new Map(CARD_CATEGORIES.map((category) => [category, items.filter((item) => item.search.category === category)]))
  const result: ForYouCard[] = []
  let round = 0
  while (result.length < items.length) {
    let added = false
    for (const category of CARD_CATEGORIES) {
      const item = byCategory.get(category)?.[round]
      if (!item) continue
      result.push({ kind: 'shop', id: `web:${item.id}`, category, item })
      added = true
    }
    if (!added) break
    round += 1
  }
  return result
}

function makePairingCard(items: ClothingItem[]): ForYouCard {
  const categories = [...new Set(items.map((item) => item.category))]
  const id = `pair:${items.map((item) => item.id).sort().join(':')}`
  const first = traitsFromWardrobe(items[0])
  const traits: RecommendationTraits = {
    ...first,
    pairingCategories: categories,
    subcategory: items.map((item) => item.subcategory).filter(Boolean).join(' + '),
    colours: [...new Set(items.flatMap((item) => item.colour))],
    material: [...new Set(items.map((item) => item.material).filter(Boolean))].join(' / '),
    pattern: items.some((item) => item.pattern !== 'solid') ? 'mixed' : 'solid',
    occasions: [...new Set(items.flatMap((item) => item.occasions))],
  }
  return { kind: 'pairing', id, category: 'pairing', items, traits }
}

function wardrobePairings(wardrobe: ClothingItem[], feedback: RecommendationFeedback[]): ForYouCard[] {
  const groups: [ClothingCategory, ClothingCategory][] = [
    ['tops', 'bottoms'], ['dresses', 'shoes'], ['tops', 'outerwear'], ['bottoms', 'shoes'],
  ]
  const cards: ForYouCard[] = []
  for (const [firstCategory, secondCategory] of groups) {
    const firstItems = wardrobe.filter((item) => item.category === firstCategory)
    const secondItems = wardrobe.filter((item) => item.category === secondCategory)
    for (const first of firstItems) {
      for (const second of secondItems) {
        if (first.id === second.id) continue
        const card = makePairingCard([first, second])
        if (feedback.some((event) => event.itemId === card.id && event.action !== 'dwell')) continue
        cards.push(card)
      }
    }
  }
  const ranked = cards.map((card) => {
    if (card.kind !== 'pairing') return { card, score: 0 }
    const ownedItems = card.items
    const colourVariety = new Set(card.traits.colours.map((colour) => colour.toLowerCase())).size
    const commonOccasions = ownedItems[0].occasions.filter((occasion) => ownedItems[1].occasions.includes(occasion)).length
    const patternClash = ownedItems.every((item) => item.pattern !== 'solid') ? -3 : 0
    const feedbackScore = scoreRecommendationFeedback(card.traits, feedback)
    const favouriteBonus = ownedItems.filter((item) => item.isFavourite).length * 0.5
    return { card, score: commonOccasions * 1.5 + (colourVariety > 1 ? 0.4 : 0) + patternClash + feedbackScore + favouriteBonus }
  })
  return ranked.sort((a, b) => b.score - a.score || a.card.id.localeCompare(b.card.id)).map(({ card }) => card)
}

function mixedDeck(shopCards: ForYouCard[], pairingCards: ForYouCard[]): ForYouCard[] {
  const deck: ForYouCard[] = []
  const byCategory = new Map(CARD_CATEGORIES.map((category) => [category, shopCards.filter((card) => card.kind === 'shop' && card.category === category)]))
  let round = 0
  let pairIndex = 0
  let shopRemaining = shopCards.length
  while (shopRemaining || pairIndex < pairingCards.length) {
    let added = false
    for (const category of CARD_CATEGORIES) {
      const card = byCategory.get(category)?.[round]
      if (!card) continue
      deck.push(card); shopRemaining -= 1; added = true
      if (deck.length % 2 === 0 && pairingCards[pairIndex]) deck.push(pairingCards[pairIndex++])
    }
    if (!added && pairingCards[pairIndex]) deck.push(pairingCards[pairIndex++])
    else if (!added) break
    round += 1
  }
  while (pairIndex < pairingCards.length) deck.push(pairingCards[pairIndex++])
  return deck
}

// ─── Checking a hunch ─────────────────────────────────────────────────────────
// Two likes this visit that share a colour, style, print or kind of piece make a
// hunch. For You then checks it with a few cards that have it and a few that
// don't, and every few swipes tries a style they haven't rated yet.

type SessionVote = { action: 'like' | 'dislike'; traits: RecommendationTraits }

function findHunch(votes: SessionVote[], checked: Set<string>): TasteHunch | null {
  const counts = new Map<string, number>()
  const bump = (dimension: TasteHunch['dimension'], value: string | undefined, by: number) => {
    const clean = value?.toLowerCase().trim()
    if (!clean || clean === 'solid' || clean === 'mixed' || clean.includes('+')) return
    const key = `${dimension}:${clean}`
    counts.set(key, (counts.get(key) ?? 0) + by)
  }
  for (const vote of votes) {
    const by = vote.action === 'like' ? 1 : -1
    bump('colours', vote.traits.colours[0], by)
    for (const style of vote.traits.aesthetics ?? []) bump('styles', style, by)
    bump('patterns', typeof vote.traits.pattern === 'string' ? vote.traits.pattern : undefined, by)
    bump('pieces', vote.traits.subcategory, by)
  }
  const best = [...counts.entries()].filter(([key, count]) => count >= 2 && !checked.has(key)).sort((a, b) => b[1] - a[1])[0]
  if (!best) return null
  const [dimension, ...rest] = best[0].split(':')
  return { dimension: dimension as TasteHunch['dimension'], value: rest.join(':') }
}

/** One card per search (its first find with a photo), in the searches' order. */
function cardsForSearches(queries: DiscoverQuery[], items: LiveProduct[], taken: Set<string>): ForYouCard[] {
  return queries.flatMap((query) => {
    const item = items.find((candidate) => candidate.search.text === query.text && candidate.imageUrl && !taken.has(`web:${candidate.id}`))
    if (!item) return []
    taken.add(`web:${item.id}`)
    return [{ kind: 'shop' as const, id: `web:${item.id}`, category: item.search.category, item, note: query.reason }]
  })
}

export function ForYouPage() {
  const profile = useUserStore((state) => state.profile)
  const wardrobe = useWardrobeStore((state) => state.items)
  const userId = profile?.id ?? 'guest'
  const feedback = useRecommendationStore((state) => state.feedbackByUser[userId] ?? [])
  const recordFeedback = useRecommendationStore((state) => state.recordFeedback)
  const clearSwipeFeedback = useRecommendationStore((state) => state.clearSwipeFeedback)
  const [ratedThisSession, setRatedThisSession] = useState(0)
  const [dragX, setDragX] = useState(0)
  const [swiping, setSwiping] = useState(false)
  // "Not sure" cards: hidden for this visit, nothing recorded.
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set())
  const taste = useMemo(() => learnTasteProfile(feedback), [feedback])

  // Live shop finds, searched with taste as of opening (re-searching on every
  // swipe would reshuffle the deck); more are fetched as the deck runs low.
  const tasteAtOpen = useRef(taste)
  const live = useLiveProducts((page) => buildDiscoverQueries(profile, tasteAtOpen.current, 'all', page))
  // Cards that check a hunch or try something new, shown right after the current card.
  const [probeCards, setProbeCards] = useState<ForYouCard[]>([])
  const [hunchNote, setHunchNote] = useState<string | null>(null)
  const sessionVotes = useRef<SessionVote[]>([])
  const checkedHunches = useRef(new Set<string>())
  const probing = useRef(false)
  const deck = useMemo(() => {
    const ratedIds = new Set(feedback.filter((event) => event.action !== 'dwell').map((event) => event.itemId))
    const pool = filterForUser(live.items, profile, taste, new Set()).filter((item) => !ratedIds.has(`web:${item.id}`))
    const diverseShop = diverseShopCards(pool)
    const pairings = wardrobePairings(wardrobe, feedback)
    // Re-ranked after every swipe: each rating changes `feedback`, so the
    // cards still to come move towards what the user likes.
    const main = mixedDeck(diverseShop, pairings).filter((entry) => !skipped.has(entry.id))
    const probes = probeCards.filter((entry) => !ratedIds.has(entry.id) && !skipped.has(entry.id))
    const probeIds = new Set(probes.map((entry) => entry.id))
    const rest = main.filter((entry) => !probeIds.has(entry.id))
    return rest.length ? [rest[0], ...probes, ...rest.slice(1)] : probes
  }, [feedback, profile, wardrobe, skipped, live.items, taste, probeCards])

  // After a swipe: check a new hunch, or every sixth swipe try untried styles.
  const probe = (votes: SessionVote[]) => {
    if (probing.current) return
    const hunch = findHunch(votes, checkedHunches.current)
    const explore = !hunch && votes.length > 0 && votes.length % 6 === 0
    if (!hunch && !explore) return
    if (hunch) checkedHunches.current.add(`${hunch.dimension}:${hunch.value}`)
    const queries = hunch
      ? buildHunchQueries(profile, hunch, taste.avoids.colours, votes.length)
      : buildExploreQueries(profile, taste, votes.length)
    if (!queries.length) return
    probing.current = true
    console.log('[forYou] checking', hunch ? `${hunch.dimension}: ${hunch.value}` : 'untried styles', queries.length, 'searches')
    void fetchLiveProducts(queries).then(({ items, status }) => {
      probing.current = false
      if (status !== 'ok') return
      const taken = new Set(deck.map((entry) => entry.id))
      const cards = cardsForSearches(queries, filterForUser(items, profile, taste, new Set()), taken)
      if (!cards.length) return
      setProbeCards((current) => [...cards, ...current])
      setHunchNote(hunch ? `You seem to like ${hunch.dimension === 'styles' ? `a ${hunch.value} style` : hunch.dimension === 'pieces' ? pluralPiece(hunch.value) : hunch.value}. A few quick ones to be sure.` : 'A few styles you haven’t tried yet. Keep or skip?')
    })
  }
  const shopLeft = deck.filter((entry) => entry.kind === 'shop').length
  const { loading: liveLoading, status: liveStatus, loadMore } = live
  // At most a few extra pages per visit, so a run of already-rated finds can't keep searching.
  const extraLoads = useRef(0)
  useEffect(() => {
    if (liveLoading || liveStatus !== 'ok' || live.items.length === 0 || shopLeft >= 4 || extraLoads.current >= 5) return
    extraLoads.current += 1
    void loadMore()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadMore is recreated each render
  }, [shopLeft, liveLoading, liveStatus, live.items.length])

  const card = deck[0]
  const decide = (action: 'like' | 'dislike') => {
    if (!card) return
    const traits = card.kind === 'shop' ? card.item.search.traits : card.traits
    recordFeedback(userId, {
      id: `${action}:${card.id}:${Date.now()}`,
      itemId: card.id,
      action,
      traits,
      createdAt: new Date().toISOString(),
    })
    if (card.kind === 'shop') {
      sessionVotes.current = [...sessionVotes.current, { action, traits }]
      probe(sessionVotes.current)
    }
    if (!deck.slice(1).some((entry) => entry.kind === 'shop' && entry.note)) setHunchNote(null)
    setRatedThisSession((current) => current + 1)
    setDragX(0)
    setSwiping(false)
  }

  const notSure = () => {
    if (!card) return
    setSkipped((current) => new Set(current).add(card.id))
    setDragX(0)
    setSwiping(false)
  }

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    setSwiping(true)
    setDragX(0)
    ;(event.currentTarget as HTMLElement).dataset.startX = String(event.clientX)
  }
  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!swiping) return
    const startX = Number(event.currentTarget.dataset.startX ?? event.clientX)
    setDragX(event.clientX - startX)
  }
  const onPointerUp = () => {
    if (Math.abs(dragX) > 90) decide(dragX > 0 ? 'like' : 'dislike')
    else { setDragX(0); setSwiping(false) }
  }

  return (
    <main className="min-h-screen bg-warm-cream px-5 pb-28 pt-28 md:pt-32">
      <div className="mx-auto max-w-5xl">
        <p className="mb-2 text-xs uppercase tracking-[0.24em] text-text-muted">Optional · made for your taste</p>
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl text-text-primary sm:text-5xl">For you</h1>
            <p className="mt-2 max-w-xl text-sm text-text-muted">Swipe as many or as few as you like: right for pieces you like, left for ones you’d skip. Every swipe tunes your daily outfits, Shop and Kaia.</p>
          </div>
          <Link to="/home" className="shrink-0 text-xs text-text-muted underline-offset-4 hover:text-text-primary hover:underline">Done for now</Link>
        </div>

        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div>

        {!card && live.loading ? (
          <p className="py-20 text-center text-sm text-text-muted">Finding pieces for you…</p>
        ) : card ? (
          <div className="mx-auto max-w-md">
            {hunchNote && <p className="mb-3 text-center text-sm text-text-primary" aria-live="polite">{hunchNote}</p>}
            <article
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight') decide('like')
                if (event.key === 'ArrowLeft') decide('dislike')
              }}
              tabIndex={0}
              aria-label={`${card.kind === 'shop' ? card.item.title : card.items.map((item) => item.name).join(' with ')}. Swipe right to like or left to dislike.`}
              className="relative touch-pan-y select-none overflow-hidden rounded-[28px] border border-text-primary/10 bg-surface shadow-lifted outline-none focus-visible:ring-2 focus-visible:ring-deep-purple"
              style={{ transform: `translateX(${dragX}px) rotate(${dragX * 0.035}deg)`, transition: swiping ? 'none' : 'transform 180ms ease-out' }}
            >
              <div className={`relative aspect-[4/5] bg-cream-200 ${card.kind === 'pairing' ? 'grid grid-cols-2 gap-0.5' : ''}`}>
                {card.kind === 'shop' ? (card.item.imageUrl ? <img src={card.item.imageUrl} alt={card.item.title} draggable={false} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><Shirt size={44} className="text-text-muted/50" /></div>) : card.items.map((wardrobeItem) => <PairingImage key={wardrobeItem.id} item={wardrobeItem} />)}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-6 pb-6 pt-24 text-white">
                  {card.kind === 'shop' ? <>{card.note && <p className="mb-2 inline-block rounded-full bg-butter-yellow/90 px-3 py-1 text-xs font-medium text-dark-purple">{card.note}</p>}<p className="text-xs uppercase tracking-[0.2em] text-white/75">Shop · {card.category} · {card.item.retailer}</p><h2 className="mt-2 font-display text-3xl leading-tight">{card.item.title}</h2>{card.item.price && <p className="mt-2 text-sm text-white/80">{card.item.price}</p>}</> : <><p className="text-xs uppercase tracking-[0.2em] text-white/75">From your Kloset · pairing idea</p><div className="mt-2 space-y-1">{card.items.map((wardrobeItem) => <h2 key={wardrobeItem.id} className="font-display text-xl leading-tight">{wardrobeItem.name}</h2>)}</div></>}
                </div>
                {dragX > 28 && <span className="absolute left-5 top-5 rounded-lg border-2 border-green-700 bg-white/90 px-3 py-1 text-sm font-bold uppercase tracking-widest text-green-800">Like</span>}
                {dragX < -28 && <span className="absolute right-5 top-5 rounded-lg border-2 border-rose-700 bg-white/90 px-3 py-1 text-sm font-bold uppercase tracking-widest text-rose-800">Skip</span>}
              </div>
            </article>
            <div className="mt-5 flex items-center justify-center gap-5">
              <button onClick={() => decide('dislike')} aria-label="Show me fewer like this" className="flex h-14 w-14 items-center justify-center rounded-full border border-text-primary/15 bg-surface text-text-muted transition hover:border-rose-300 hover:text-rose-700"><ThumbsDown size={21} /></button>
              <button onClick={notSure} className="h-10 rounded-full px-4 text-xs text-text-muted transition hover:bg-text-primary/5 hover:text-text-primary">Not sure</button>
              <button onClick={() => decide('like')} aria-label="I like this" className="flex h-14 w-14 items-center justify-center rounded-full bg-deep-purple text-butter-yellow transition hover:scale-105"><Heart size={22} /></button>
            </div>
            <p className="mt-3 text-center text-xs text-text-muted">← Skip this style · Like this style → <span className="tabular-nums">· {ratedThisSession} rated this visit</span></p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-lg flex-col items-center rounded-3xl border border-text-primary/10 bg-surface px-8 py-14 text-center shadow-lifted">
            <Heart size={28} className="text-deep-purple" />
            <h2 className="mt-4 font-display text-3xl text-text-primary">You’re all caught up</h2>
            <p className="mt-2 text-sm text-text-muted">Your choices are saved and will shape future recommendations.</p>
            <button onClick={() => { clearSwipeFeedback(userId); setRatedThisSession(0); setSkipped(new Set()); setProbeCards([]); setHunchNote(null); sessionVotes.current = []; checkedHunches.current.clear() }} className="mt-6 inline-flex items-center gap-2 rounded-full bg-deep-purple px-5 py-3 text-sm text-butter-yellow"><RotateCcw size={16} /> Start over</button>
          </div>
        )}
        </div>

        <TastePanel taste={taste} />
        </div>
      </div>
    </main>
  )
}

function PairingImage({ item }: { item: ClothingItem }) {
  const imageUrl = useItemImage(item)
  return imageUrl ? <img src={imageUrl} alt={item.name} draggable={false} className="h-full min-h-0 w-full object-cover" /> : <div className="flex h-full items-center justify-center bg-cream-200"><Shirt size={36} className="text-text-muted/50" /></div>
}

const CHIP_GROUPS: { key: keyof ReturnType<typeof learnTasteProfile>['loves']; label: string }[] = [
  { key: 'colours', label: 'Colours' },
  { key: 'patterns', label: 'Patterns' },
  { key: 'styles', label: 'Style' },
  { key: 'materials', label: 'Fabrics' },
  { key: 'pieces', label: 'Pieces' },
]

const titleCase = (value: string) => value.replace(/(^|[\s-])\w/g, (m) => m.toUpperCase())

/** What Kloset has learned so far, updated with every swipe and outfit rating. */
function TastePanel({ taste }: { taste: ReturnType<typeof learnTasteProfile> }) {
  const hasLoves = CHIP_GROUPS.some(({ key }) => taste.loves[key].length) || taste.patternLean
  const hasAvoids = CHIP_GROUPS.some(({ key }) => taste.avoids[key].length)
  return (
    <aside aria-live="polite" aria-label="Your taste so far" className="rounded-3xl border border-text-primary/10 bg-surface p-6 lg:sticky lg:top-28">
      <h2 className="font-display text-2xl text-text-primary">Your taste so far</h2>
      <p className="mt-1 text-xs text-text-muted">From {taste.ratedCount} rating{taste.ratedCount === 1 ? '' : 's'}: swipes here, thumbs on outfits, and looks you saved or wore.</p>

      {!hasLoves && !hasAvoids ? (
        <p className="mt-5 text-sm leading-relaxed text-text-muted">
          {taste.ratedCount < 4 ? 'Rate a few pieces and Kloset will start to spot what you love — colours, prints, fabrics and styles.' : 'No clear pattern yet. Keep going and it will sharpen.'}
        </p>
      ) : (
        <div className="mt-5 space-y-5">
          {taste.patternLean && (
            <p className="font-display text-lg italic text-text-primary">
              {taste.patternLean === 'prints' ? 'You lean towards prints.' : 'You lean towards solids.'}
            </p>
          )}
          {hasLoves && <TasteChips title="You love" groups={taste.loves} tone="love" />}
          {hasAvoids && <TasteChips title="Not for you" groups={taste.avoids} tone="avoid" />}
        </div>
      )}
    </aside>
  )
}

function TasteChips({ title, groups, tone }: { title: string; groups: ReturnType<typeof learnTasteProfile>['loves']; tone: 'love' | 'avoid' }) {
  return (
    <div>
      <p className="mb-2 text-2xs uppercase tracking-ultra-wide text-text-muted">{title}</p>
      <dl className="space-y-2">
        {CHIP_GROUPS.filter(({ key }) => groups[key].length).map(({ key, label }) => (
          <div key={key} className="flex flex-wrap items-baseline gap-1.5">
            <dt className="w-16 shrink-0 text-xs text-text-muted">{label}</dt>
            {groups[key].map((value) => (
              <dd key={value} className={tone === 'love'
                ? 'rounded-full bg-butter-yellow/15 px-2.5 py-0.5 text-xs text-text-primary'
                : 'rounded-full border border-text-primary/15 px-2.5 py-0.5 text-xs text-text-muted line-through decoration-text-muted/50'}>
                {titleCase(value)}
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </div>
  )
}
