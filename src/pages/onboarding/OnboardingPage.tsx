import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { ArrowRight, Check, Search, type LucideIcon } from 'lucide-react'
import { HangerIcon } from '@/components/ui/HangerIcon'
import { clsx } from 'clsx'

import { OnboardingLayout } from './OnboardingLayout'
import { occupationOptions, genderStyleOptions } from './onboardingData'
import { buildOnboardingQueries, buildSimilarQueries, isForAdults } from '@/lib/discoverFeed'
import { fetchLiveProducts, smallImage, useLiveProducts, type LiveProduct } from '@/lib/liveShop'
import { ALL_BRANDS, brandKey, canonicalBrand, moreBrandsFor, relatedBrands, searchBrands, suggestedBrandsFor } from '@/lib/brands'
import { useRecommendationStore } from '@/store/recommendationStore'
import { AgeRuler } from '@/components/ui/AgeRuler'
import { TextInput } from '@/components/ui/TextInput'
import { Button } from '@/components/ui/Button'
import { useUserStore } from '@/store/userStore'
import { useAuth } from '@/contexts/AuthContext'
import { saveFavouriteBrands, upsertProfile } from '@/lib/profileService'
import type { UserProfile, StylePreference, Occasion, AgeRange, RecommendationFrequency } from '@/types'

// ─── Draft state ─────────────────────────────────────────────────────────────

interface OnboardingDraft {
  name: string
  ageRange: AgeRange | ''
  occupation: string
  lifestyle: string
  styleItemSelections: string[]
  stylePreferences: StylePreference[]
  typicalOccasions: Occasion[]
  favouriteColours: string[]
  avoidColours: string[]
  genderStylePreference: UserProfile['genderStylePreference'] | ''
  favouriteBrands: string[]
  recommendationFrequency: RecommendationFrequency | ''
}

const INITIAL_DRAFT: OnboardingDraft = {
  name: '',
  ageRange: '',
  occupation: '',
  lifestyle: '',
  styleItemSelections: [],
  stylePreferences: [],
  typicalOccasions: [],
  favouriteColours: [],
  avoidColours: [],
  genderStylePreference: '',
  favouriteBrands: [],
  recommendationFrequency: '',
}

const TOTAL_STEPS = 6

function profileToDraft(profile: UserProfile): OnboardingDraft {
  return {
    name: profile.name,
    ageRange: profile.ageRange,
    occupation: profile.occupation,
    lifestyle: profile.lifestyle,
    styleItemSelections: profile.styleItemSelections ?? [],
    stylePreferences: profile.stylePreferences,
    typicalOccasions: profile.typicalOccasions,
    favouriteColours: profile.favouriteColours,
    avoidColours: profile.avoidColours,
    genderStylePreference: profile.genderStylePreference ?? '',
    favouriteBrands: profile.favouriteBrands ?? [],
    recommendationFrequency: profile.recommendationFrequency,
  }
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function OnboardingPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const profile = useUserStore((s) => s.profile)
  const loadedForUserId = useUserStore((s) => s.loadedForUserId)

  const isEditMode = new URLSearchParams(location.search).get('edit') === 'true'
  // Until Supabase answers we can't tell a new user from a returning one on a fresh device.
  const profileLoaded = !!user && loadedForUserId === user.id
  const alreadyOnboarded = profileLoaded && !!profile?.onboardingComplete && !isEditMode

  useEffect(() => {
    if (alreadyOnboarded) {
      console.log('[onboarding] already complete, skipping to wardrobe')
      navigate('/wardrobe', { replace: true })
    }
  }, [alreadyOnboarded, navigate])

  if (!profileLoaded || alreadyOnboarded) {
    return (
      <div className="min-h-screen bg-warm-cream flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-butter-yellow/30 border-t-butter-yellow animate-spin" />
      </div>
    )
  }

  return <OnboardingFlow isEditMode={isEditMode} />
}

function OnboardingFlow({ isEditMode }: { isEditMode: boolean }) {
  const navigate = useNavigate()
  const setProfile = useUserStore((s) => s.setProfile)
  const recordFeedbackBatch = useRecommendationStore((s) => s.recordFeedbackBatch)
  // The live pieces behind each pick, so finishing can record them as likes.
  const pickedProducts = useRef(new Map<string, LiveProduct>())
  const profile = useUserStore((s) => s.profile)
  const { user } = useAuth()

  const [step, setStep] = useState(1)
  const [draft, setDraft] = useState<OnboardingDraft>(
    isEditMode && profile ? profileToDraft(profile) : INITIAL_DRAFT
  )
  const [animating, setAnimating] = useState(false)
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')

  const update = useCallback(
    <K extends keyof OnboardingDraft>(key: K, value: OnboardingDraft[K]) => {
      setDraft((d) => ({ ...d, [key]: value }))
    },
    []
  )

  const toggleArray = useCallback(
    <T,>(key: keyof OnboardingDraft, value: T) => {
      setDraft((d) => {
        const arr = d[key] as T[]
        const exists = arr.includes(value)
        return {
          ...d,
          [key]: exists ? arr.filter((v) => v !== value) : [...arr, value],
        }
      })
    },
    []
  )

  const canAdvance = (): boolean => {
    switch (step) {
      case 1: return draft.name.trim().length >= 2
      case 2: return draft.ageRange !== ''
      default: return true // everything after age is optional
    }
  }

  const transition = (nextStep: number, dir: 'forward' | 'back') => {
    setAnimating(true)
    setDirection(dir)
    setTimeout(() => {
      setStep(nextStep)
      setAnimating(false)
    }, 220)
  }

  const goNext = () => {
    if (step < TOTAL_STEPS) {
      transition(step + 1, 'forward')
    } else {
      handleComplete()
    }
  }

  const goBack = () => {
    if (step > 1) transition(step - 1, 'back')
  }

  const handleComplete = async () => {
    const now = new Date().toISOString()
    const newProfile: UserProfile = {
      id: user?.id ?? crypto.randomUUID(),
      name: draft.name.trim(),
      ageRange: draft.ageRange as AgeRange,
      occupation: draft.occupation.trim(),
      // No longer asked; an older profile keeps what it had.
      lifestyle: draft.lifestyle.trim(),
      styleItemSelections: draft.styleItemSelections,
      // No longer asked; an older profile keeps what it had.
      stylePreferences: draft.stylePreferences,
      typicalOccasions: draft.typicalOccasions,
      favouriteColours: draft.favouriteColours,
      avoidColours: draft.avoidColours,
      genderStylePreference: (draft.genderStylePreference as UserProfile['genderStylePreference']) || undefined,
      favouriteBrands: draft.favouriteBrands,
      // No longer asked; new profiles default to daily suggestions.
      recommendationFrequency: (draft.recommendationFrequency || 'daily') as RecommendationFrequency,
      onboardingComplete: true,
      createdAt: now,
      updatedAt: now,
    }
    setProfile(newProfile)
    // Picked pieces teach Kloset their taste, like a heart on Shop (same ids).
    const picks = draft.styleItemSelections.map((key) => pickedProducts.current.get(key)).filter((p): p is LiveProduct => !!p)
    if (picks.length) {
      recordFeedbackBatch(newProfile.id, picks.map((product) => ({
        id: `like:web:${product.id}:onboarding`,
        itemId: `web:${product.id}`,
        action: 'like' as const,
        traits: product.search.traits,
        createdAt: now,
      })))
    }
    if (user) {
      // On failure the local copy stays and useDataSync re-uploads it on the next load.
      const saved = await upsertProfile(user.id, newProfile)
      const brandsSaved = await saveFavouriteBrands(user.id, draft.favouriteBrands)
      console.log('[onboarding] completed', { savedToServer: saved, brandsSaved, picks: picks.length, brands: draft.favouriteBrands.length })
    }
    navigate(isEditMode ? '/profile' : '/wardrobe')
  }

  const audience: 'all' | 'women' | 'men' = draft.genderStylePreference === 'masculine' ? 'men' : draft.genderStylePreference === 'feminine' ? 'women' : 'all'

  const stepClass = clsx(
    'transition-all duration-200',
    animating
      ? direction === 'forward'
        ? 'opacity-0 translate-x-6'
        : 'opacity-0 -translate-x-6'
      : 'opacity-100 translate-x-0'
  )

  return (
    <OnboardingLayout
      step={step}
      totalSteps={TOTAL_STEPS}
      onBack={step > 1 ? goBack : undefined}
      // Name and age are required; everything after them can be skipped.
      onSkip={step >= 3 && !isEditMode && !animating ? handleComplete : undefined}
    >
      <div className={stepClass}>
        {step === 1 && (
          <Step1Name
            value={draft.name}
            onChange={(v) => update('name', v)}
            onNext={goNext}
            canAdvance={canAdvance()}
          />
        )}
        {step === 2 && (
          <Step2Age
            value={draft.ageRange}
            onChange={(v) => update('ageRange', v)}
            onNext={goNext}
          />
        )}
        {step === 3 && (
          <Step3Occupation
            value={draft.occupation}
            onChange={(v) => update('occupation', v)}
            onNext={goNext}
          />
        )}
        {step === 4 && (
          <Step9Gender
            value={draft.genderStylePreference ?? ''}
            onChange={(v) => update('genderStylePreference', v)}
            onNext={goNext}
          />
        )}
        {step === 5 && (
          <Step4Catalogue
            selected={draft.styleItemSelections}
            styles={draft.stylePreferences}
            ageRange={draft.ageRange}
            preferredAudience={audience}
            onToggle={(key, product) => { pickedProducts.current.set(key, product); toggleArray('styleItemSelections', key) }}
            onNext={goNext}
          />
        )}
        {step === 6 && (
          <StepBrands
            selected={draft.favouriteBrands}
            ageRange={draft.ageRange}
            audience={audience}
            onToggle={(brand) => setDraft((d) => ({
              ...d,
              favouriteBrands: d.favouriteBrands.some((b) => brandKey(b) === brandKey(brand))
                ? d.favouriteBrands.filter((b) => brandKey(b) !== brandKey(brand))
                : [...d.favouriteBrands, brand].slice(-50),
            }))}
            onNext={goNext}
          />
        )}
      </div>
    </OnboardingLayout>
  )
}

// ─── Shared sub-components ────────────────────────────────────────────────────

function StepHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-8">
      <h2 className="font-display text-3xl sm:text-4xl font-medium text-text-primary leading-tight text-balance">
        {title}
      </h2>
      {subtitle && <p className="mt-3 text-text-muted text-base leading-relaxed">{subtitle}</p>}
    </div>
  )
}

// The one footer every step uses. The last step finishes with "Build my Kloset".
function StepActions({
  onNext,
  canAdvance = true,
  nextLabel = 'Continue',
  final = false,
}: {
  onNext: () => void
  canAdvance?: boolean
  nextLabel?: string
  final?: boolean
}) {
  return (
    <div className="mt-10">
      <Button size="lg" onClick={onNext} disabled={!canAdvance} className="group">
        {final && <HangerIcon size={16} />}
        {nextLabel}
        <ArrowRight
          size={16}
          className="transition-transform duration-200 group-hover:translate-x-1"
        />
      </Button>
    </div>
  )
}

// A tap-to-pick tile: icon plus a short label. Used for every single- and multi-choice step.
function OptionTile({
  label,
  icon: Icon,
  selected,
  onClick,
}: {
  label: string
  icon?: LucideIcon
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={clsx(
        'relative flex flex-col items-start gap-3 p-4 rounded-2xl border text-left transition-all duration-200',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow',
        selected
          ? 'bg-dark-purple text-butter-yellow border-dark-purple shadow-soft'
          : 'bg-surface text-text-primary border-text-primary/15 hover:border-text-primary/40'
      )}
    >
      {Icon && (
        <span
          className={clsx(
            'w-9 h-9 rounded-full flex items-center justify-center',
            selected ? 'bg-butter-yellow/15' : 'bg-text-primary/5'
          )}
        >
          <Icon size={18} strokeWidth={1.5} />
        </span>
      )}
      <span className="text-sm font-medium leading-tight">{label}</span>
      {selected && <Check size={14} className="absolute top-3 right-3" />}
    </button>
  )
}

const TILE_GRID = 'grid grid-cols-2 sm:grid-cols-3 gap-3'

// Step 1 — Name
function Step1Name({
  value,
  onChange,
  onNext,
  canAdvance,
}: {
  value: string
  onChange: (v: string) => void
  onNext: () => void
  canAdvance: boolean
}) {
  return (
    <div>
      <StepHeading title="What should we call you?" />
      <TextInput
        autoFocus
        placeholder="Your name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && canAdvance && onNext()}
        className="text-lg"
      />
      <StepActions onNext={onNext} canAdvance={canAdvance} />
    </div>
  )
}

// Step 2 — Age: pick an exact age on a ruler; it's saved as its age group.
const MIN_AGE = 10
const MAX_AGE = 80
const DEFAULT_AGE = 25

function ageToRange(age: number): AgeRange {
  if (age < 18) return 'under-18'
  if (age <= 24) return '18-24'
  if (age <= 34) return '25-34'
  if (age <= 44) return '35-44'
  if (age <= 54) return '45-54'
  return '55+'
}

// Where the ruler starts when editing a saved profile, which only has the group.
const RANGE_START_AGE: Record<AgeRange, number> = {
  'under-18': 16, '18-24': 21, 'under-25': 21, '25-34': 29, '35-44': 39, '45-54': 49, '55+': 58,
}

function Step2Age({
  value,
  onChange,
  onNext,
}: {
  value: AgeRange | ''
  onChange: (v: AgeRange) => void
  onNext: () => void
}) {
  const [age, setAge] = useState(value ? RANGE_START_AGE[value] : DEFAULT_AGE)
  const next = () => {
    onChange(ageToRange(age))
    onNext()
  }

  return (
    <div>
      <StepHeading title="How old are you?" subtitle="So we suggest pieces and brands that suit you." />
      <AgeRuler value={age} min={MIN_AGE} max={MAX_AGE} onChange={setAge} onEnter={next} />
      <StepActions onNext={next} />
    </div>
  )
}

// Step 3 — Occupation, optional (pick a tile, which moves on by itself, or type your own)
function Step3Occupation({
  value,
  onChange,
  onNext,
}: {
  value: string
  onChange: (v: string) => void
  onNext: () => void
}) {
  const isPreset = occupationOptions.some((opt) => opt.label === value)
  const [custom, setCustom] = useState(isPreset ? '' : value)

  return (
    <div>
      <StepHeading title="What do you do?" subtitle="Kaia plans outfits around your days." />
      <div className={TILE_GRID}>
        {occupationOptions.map((opt) => (
          <OptionTile
            key={opt.label}
            label={opt.label}
            icon={opt.icon}
            selected={value === opt.label}
            onClick={() => {
              setCustom('')
              onChange(opt.label)
              setTimeout(onNext, 250)
            }}
          />
        ))}
      </div>
      <div className="mt-6">
        <TextInput
          placeholder="Something else? Type it here"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value)
            onChange(e.target.value)
          }}
          onKeyDown={(e) => e.key === 'Enter' && onNext()}
        />
      </div>
      <StepActions onNext={onNext} />
    </div>
  )
}

// Step 4 — Style Catalogue
// "Pick pieces you'd wear", Spotify-style: photos only, no store names or
// filters. Tapping a piece adds a few more like it right after it, so the grid
// follows their taste. Pieces suit their age and mix clothes, shoes and the
// odd bag. Each pick is kept as readable text for Kaia ("tops: Linen shirt")
// and recorded as a like when onboarding finishes.
const pickKey = (item: LiveProduct) => `${item.search.category}: ${item.title.slice(0, 100)}`

function Step4Catalogue({
  selected,
  styles,
  ageRange,
  preferredAudience,
  onToggle,
  onNext,
}: {
  selected: string[]
  styles: StylePreference[]
  ageRange: string
  preferredAudience: 'all' | 'women' | 'men'
  onToggle: (key: string, product: LiveProduct) => void
  onNext: () => void
}) {
  const { items, loading, status, loadMore, retry } = useLiveProducts((page) => buildOnboardingQueries(styles, preferredAudience, page, ageRange))
  // Pieces found after a pick, shown right after the piece that was picked.
  const [moreLike, setMoreLike] = useState<Record<string, LiveProduct[]>>({})
  const [hidden, setHidden] = useState<Set<string>>(new Set())

  const pickPiece = (item: LiveProduct) => {
    const key = pickKey(item)
    const wasPicked = selected.includes(key)
    onToggle(key, item)
    if (wasPicked || moreLike[item.id]) return
    void fetchLiveProducts(buildSimilarQueries(item, preferredAudience)).then(({ items: found }) => {
      setMoreLike((current) => {
        const shown = new Set([...items.map((p) => p.id), ...Object.values(current).flat().map((p) => p.id)])
        return { ...current, [item.id]: found.filter((p) => !shown.has(p.id) && p.id !== item.id).slice(0, 3) }
      })
    })
  }

  const [loaded, setLoaded] = useState<Set<string>>(new Set())
  // Base pieces with each pick's "more like this" right after it; only clothes for adults, each once.
  const grid = items.flatMap((item) => [item, ...(moreLike[item.id] ?? [])])
    .filter((item, i, all) => !hidden.has(item.id) && !!item.imageUrl && isForAdults(item) && all.findIndex((other) => other.id === item.id) === i)

  // Every photo in a batch failed or was filtered out: fetch the next batch
  // rather than leave the grid empty (at most twice).
  const refills = useRef(0)
  useEffect(() => {
    if (loading || status !== 'ok' || !items.length || grid.length || refills.current >= 2) return
    refills.current += 1
    void loadMore()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadMore is recreated each render
  }, [loading, status, items.length, grid.length])

  return (
    <div>
      <StepHeading title="Pick pieces you’d wear" subtitle="Tap what you like and we’ll show more like it." />

      {status !== 'ok' && !grid.length && (
        <p className="py-8 text-center text-sm text-text-muted">Couldn’t load pieces right now. <button type="button" onClick={() => void retry()} className="underline underline-offset-4">Try again</button>, or continue without picks.</p>
      )}

      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
        {grid.map((item, index) => {
          const isSelected = selected.includes(pickKey(item))
          const isLoaded = loaded.has(item.id)
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => pickPiece(item)}
              aria-pressed={isSelected}
              aria-label={item.title}
              className={clsx(
                'relative aspect-[3/4] overflow-hidden rounded-2xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow',
                // A soft placeholder until the photo arrives, so the grid never looks empty.
                isLoaded ? 'bg-white' : 'animate-pulse bg-text-primary/10',
                isSelected ? 'scale-[0.95] ring-2 ring-butter-yellow ring-offset-2 ring-offset-warm-cream' : 'hover:scale-[0.98]'
              )}
            >
              <img
                src={smallImage(item.imageUrl)}
                alt=""
                referrerPolicy="no-referrer"
                // The first rows load straight away; the rest as they scroll in.
                loading={index < 10 ? 'eager' : 'lazy'}
                decoding="async"
                className={clsx('h-full w-full object-cover object-top transition-opacity duration-300', isLoaded ? 'opacity-100' : 'opacity-0')}
                onError={(e) => {
                  // The smaller copy didn't work: try the original once, then give up on this piece.
                  const original = item.imageUrl ?? ''
                  if (original && e.currentTarget.src !== original) { e.currentTarget.src = original; return }
                  setHidden((current) => new Set(current).add(item.id))
                }}
                // Logos and banners load tiny or very wide; product photos don't.
                onLoad={(e) => {
                  const { naturalWidth: w, naturalHeight: h } = e.currentTarget
                  if (w < 160 || h < 160 || w / h > 1.6) setHidden((current) => new Set(current).add(item.id))
                  else setLoaded((current) => new Set(current).add(item.id))
                }}
              />
              {isSelected && (
                <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-butter-yellow shadow-soft">
                  <Check size={13} className="text-warm-cream" />
                </span>
              )}
            </button>
          )
        })}
        {(loading || (!grid.length && status === 'ok')) && Array.from({ length: grid.length ? 5 : 10 }).map((_, i) => <div key={`skeleton-${i}`} className="aspect-[3/4] animate-pulse rounded-2xl bg-text-primary/8" />)}
      </div>

      {!loading && grid.length > 0 && (
        <div className="mt-6 flex justify-center">
          <button type="button" onClick={() => void loadMore()} className="rounded-full border border-text-primary/15 px-5 py-2.5 text-sm text-text-primary transition-colors hover:border-text-primary/40">Show more pieces</button>
        </div>
      )}

      <StepActions onNext={onNext} nextLabel={selected.length > 0 ? `Continue with ${selected.length} ${selected.length === 1 ? 'pick' : 'picks'}` : 'Continue'} />
    </div>
  )
}

// Step 4 — Who they shop for, optional. Picking one moves on by itself.
function Step9Gender({
  value,
  onChange,
  onNext,
}: {
  value: string
  onChange: (v: UserProfile['genderStylePreference']) => void
  onNext: () => void
}) {
  return (
    <div>
      <StepHeading title="Which clothes should we show you?" />
      <div className="grid grid-cols-3 gap-3">
        {genderStyleOptions.map((opt) => (
          <OptionTile
            key={opt.value}
            label={opt.label}
            selected={value === opt.value}
            onClick={() => {
              onChange(opt.value)
              setTimeout(onNext, 250)
            }}
          />
        ))}
      </div>
      <StepActions onNext={onNext} />
    </div>
  )
}

// Step 6 — Brands they like, optional and last. The same chips as every other
// question: suggestions lean on age and who they shop for, tapping one slips a few
// similar brands in right after it, and any brand can be searched. Saved as
// favourite brands, which Shop shows first.
const BRAND_STEP = 24

function StepBrands({
  selected,
  ageRange,
  audience,
  onToggle,
  onNext,
}: {
  selected: string[]
  ageRange: string
  audience: 'all' | 'women' | 'men'
  onToggle: (brand: string) => void
  onNext: () => void
}) {
  const [query, setQuery] = useState('')
  // Brands brought in by tapping another, keyed by the brand that was tapped.
  const [revealed, setRevealed] = useState<Record<string, string[]>>({})
  // Their age's list first; "Show more brands" adds other ages', then every brand we know.
  const [shownCount, setShownCount] = useState(BRAND_STEP)
  const allSuggested = useMemo(() => {
    const base = suggestedBrandsFor(ageRange, audience)
    return [...base, ...moreBrandsFor(ageRange, audience, base)]
  }, [ageRange, audience])
  const suggested = allSuggested.slice(0, shownCount)
  const typed = query.trim()
  const field = useMemo(() => {
    const out: string[] = []
    const add = (name: string) => { if (!out.some((other) => brandKey(other) === brandKey(name))) out.push(name) }
    // Tapped chips stay where they are; brands picked by search join at the front.
    const searched = selected.filter((brand) => !suggested.some((other) => brandKey(other) === brandKey(brand)))
    for (const name of [...searched, ...suggested]) {
      add(name)
      for (const related of revealed[brandKey(name)] ?? []) add(related)
    }
    return out
  }, [selected, suggested, revealed])
  const shown = typed
    ? [...new Set([...searchBrands(typed).slice(0, 15), ...(typed.length >= 2 && !ALL_BRANDS.some((name) => brandKey(name) === brandKey(canonicalBrand(typed))) ? [typed] : [])])]
    : field
  const isSelected = (name: string) => selected.some((brand) => brandKey(brand) === brandKey(name))
  const newlyRevealed = new Set(Object.values(revealed).flat().map(brandKey))

  const tap = (name: string) => {
    const brand = canonicalBrand(name)
    if (!isSelected(brand) && !revealed[brandKey(brand)]) {
      setRevealed((current) => ({ ...current, [brandKey(brand)]: relatedBrands(brand, audience, field) }))
    }
    onToggle(brand)
  }

  return (
    <div>
      <StepHeading title="Brands you like" subtitle="Tap a few and we’ll suggest similar ones. They show first when you shop." />
      <label className="mb-6 flex items-center gap-3 rounded-full border border-text-primary/15 bg-surface px-5 py-3 text-text-muted transition-colors focus-within:border-text-primary/50">
        <Search size={16} strokeWidth={1.5} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          type="search"
          placeholder="Search any brand"
          aria-label="Search brands"
          className="min-w-0 flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
        />
      </label>
      <div className="flex flex-wrap gap-2.5">
        {shown.map((name) => {
          const on = isSelected(name)
          return (
            <button
              key={name}
              type="button"
              onClick={() => tap(name)}
              aria-pressed={on}
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-sm font-medium transition-colors duration-200',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow focus-visible:ring-offset-2 focus-visible:ring-offset-warm-cream',
                on
                  ? 'bg-dark-purple text-butter-yellow border-dark-purple shadow-soft'
                  : 'bg-surface text-text-primary border-text-primary/15 hover:border-text-primary/40',
                newlyRevealed.has(brandKey(name)) && 'motion-safe:animate-fade-in'
              )}
            >
              {on && <Check size={14} aria-hidden />}
              {name}
            </button>
          )
        })}
      </div>
      {typed && shown.length === 0 && <p className="text-sm text-text-muted">No brands match “{typed}”.</p>}
      {!typed && shownCount < allSuggested.length && (
        <button
          type="button"
          onClick={() => setShownCount((count) => count + BRAND_STEP)}
          className="mt-5 text-sm text-text-muted underline underline-offset-4 transition-colors hover:text-text-primary"
        >
          Show more brands
        </button>
      )}
      <StepActions
        onNext={onNext}
        final
        nextLabel={selected.length > 0 ? `Build my Kloset with ${selected.length} ${selected.length === 1 ? 'brand' : 'brands'}` : 'Build my Kloset'}
      />
    </div>
  )
}
