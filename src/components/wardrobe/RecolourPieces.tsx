import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, X } from 'lucide-react'
import { clsx } from 'clsx'
import { useAuth } from '@/contexts/AuthContext'
import { useItemImage } from '@/hooks/useItemImage'
import { COLOUR_PALETTE, colourNameToHex } from '@/lib/colourUtils'
import { markRecolourReviewed, type RecolourCandidate } from '@/lib/recolour'
import { updateItem as saveItem } from '@/lib/wardrobeService'
import { useWardrobeStore } from '@/store/wardrobeStore'

// One list of pieces whose colour tag may be off (see src/lib/recolour.ts).
// Each starts on the suggested colour, or on "keep" when only the photo can
// tell; tap Change to pick up to two colours. Save applies the changes.

function Swatches({ colours }: { colours: string[] }) {
  if (!colours.length) return <span className="text-xs text-text-muted">No colour</span>
  return (
    <span className="inline-flex items-center gap-1.5">
      {colours.map((colour) => (
        <span key={colour} className="inline-flex items-center gap-1 text-xs text-text-primary">
          <span className="h-3.5 w-3.5 rounded-full ring-1 ring-text-primary/15" style={{ backgroundColor: colourNameToHex(colour) }} />
          {colour}
        </span>
      ))}
    </span>
  )
}

function Row({ candidate, choice, onChoose }: { candidate: RecolourCandidate; choice: string[] | null; onChoose: (colours: string[] | null) => void }) {
  const { item, suggested } = candidate
  const imageUrl = useItemImage(item)
  const [picking, setPicking] = useState(false)
  const changed = choice !== null
  const toggle = (name: string) => {
    const current = choice ?? []
    const next = current.includes(name) ? current.filter((c) => c !== name) : [...current, name].slice(-2)
    onChoose(next.length ? next : null)
  }
  return (
    <li className="flex gap-4 border-b border-text-primary/10 py-4">
      <div className="h-20 w-16 shrink-0 overflow-hidden rounded-xl bg-tile">
        {imageUrl && <img src={imageUrl} alt={item.name} className="h-full w-full object-cover" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-text-primary">{item.name}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2">
          <Swatches colours={item.colour} />
          {changed && <><ArrowRight size={12} className="text-text-muted" /><Swatches colours={choice} /></>}
        </p>
        {!suggested && !changed && <p className="mt-1 text-xs text-text-muted">Check the photo: is it really {item.colour[0]}?</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          {suggested && (
            <button type="button" onClick={() => onChoose(changed ? null : suggested)} aria-pressed={changed} className={clsx('rounded-full border px-3 py-1 text-xs transition-colors', changed ? 'border-text-primary/15 text-text-muted hover:text-text-primary' : 'border-dark-purple bg-dark-purple text-butter-yellow')}>
              {changed ? `Keep ${item.colour[0] ?? 'as is'}` : `Use ${suggested.join(' and ')}`}
            </button>
          )}
          <button type="button" onClick={() => setPicking((open) => !open)} aria-expanded={picking} className="rounded-full border border-text-primary/15 px-3 py-1 text-xs text-text-primary hover:border-text-primary/40">
            {picking ? 'Done' : 'Change'}
          </button>
        </div>
        {picking && (
          <div className="mt-3 flex flex-wrap gap-2">
            {COLOUR_PALETTE.map((colour) => {
              const selected = (choice ?? []).includes(colour.name)
              return (
                <button
                  key={colour.name}
                  type="button"
                  title={colour.name}
                  aria-label={colour.name}
                  aria-pressed={selected}
                  onClick={() => toggle(colour.name)}
                  className={clsx('h-7 w-7 rounded-full ring-offset-2 ring-offset-warm-cream transition', selected ? 'ring-2 ring-text-primary' : 'ring-1 ring-text-primary/15')}
                  style={{ backgroundColor: colourNameToHex(colour.name) }}
                />
              )
            })}
          </div>
        )}
      </div>
    </li>
  )
}

export function RecolourPieces({ candidates, onClose }: { candidates: RecolourCandidate[]; onClose: () => void }) {
  const { user } = useAuth()
  // Per piece: the colours to save, or null to keep the current tag.
  const [choices, setChoices] = useState<Record<string, string[] | null>>(() =>
    Object.fromEntries(candidates.map(({ item, suggested }) => [item.id, suggested])))
  const changes = candidates.filter(({ item }) => {
    const choice = choices[item.id]
    return choice && choice.join('|') !== item.colour.join('|')
  })

  const close = () => {
    // Everything shown has been looked at, changed or kept.
    markRecolourReviewed(candidates.map(({ item }) => item.id))
    onClose()
  }
  const save = () => {
    for (const { item } of changes) {
      const colour = choices[item.id] as string[]
      useWardrobeStore.getState().updateItem(item.id, { colour })
      if (user) saveItem(user.id, { ...item, colour }).catch((error) => console.error('[recolour] save failed', item.id, error))
    }
    console.log('[recolour] saved', { changed: changes.length, reviewed: candidates.length })
    close()
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Check colours" className="fixed inset-0 z-[70] flex flex-col bg-warm-cream">
      <button type="button" onClick={close} aria-label="Close" className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-surface/90 ring-1 ring-text-primary/10 text-text-primary">
        <X size={18} strokeWidth={1.5} />
      </button>
      <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-5 pb-6 pt-14 sm:px-8">
        <h2 className="font-display text-3xl text-text-primary">Check colours</h2>
        <p className="mt-2 text-sm text-text-muted">
          Kloset knows true reds, pinks, greens and blues now. These pieces may have been tagged a near colour instead. Outfits avoid clashes better when colours are right.
        </p>
        <ul className="mt-4">
          {candidates.map((candidate) => (
            <Row
              key={candidate.item.id}
              candidate={candidate}
              choice={choices[candidate.item.id] ?? null}
              onChoose={(colours) => setChoices((current) => ({ ...current, [candidate.item.id]: colours }))}
            />
          ))}
        </ul>
      </div>
      <div className="mx-auto flex w-full max-w-xl gap-3 border-t border-text-primary/10 px-5 py-4 sm:px-8">
        <button type="button" onClick={close} className="h-12 flex-1 rounded-full border border-text-primary/20 text-xs font-medium uppercase tracking-widest text-text-primary">Keep all</button>
        <button type="button" onClick={save} disabled={!changes.length} className="h-12 flex-[2] rounded-full bg-text-primary text-xs font-medium uppercase tracking-widest text-warm-cream disabled:opacity-40">
          {changes.length ? `Save ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}` : 'No changes'}
        </button>
      </div>
    </div>,
    document.body,
  )
}
