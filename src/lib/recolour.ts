import { isSamplePiece } from '@/lib/sampleData'
import { coloursFromName } from '@/lib/stylist'
import type { ClothingItem } from '@/types'

// Kloset's palette used to have no true brights, so photo tagging squeezed a
// red into Burgundy or Rust, a green into Forest Green, a pink into Blush.
// The outfit rules (two reds, one colour, prints with neutrals) need true
// colours, so the recolour review offers each piece whose tag may be off:
// - its name says another colour ("Red & Navy Colour-Block Sweater" tagged
//   Burgundy): the name's colours are suggested;
// - its name has no colour ("Pants") and it's tagged one of those old
//   stand-ins: it's listed to check against its photo.
// Reading the name costs nothing; no photo is sent anywhere.

/** Tags the old palette used for brights it didn't have. */
const STAND_INS = new Set(['Burgundy', 'Rust', 'Terracotta', 'Forest Green', 'Cobalt', 'Gold', 'Plum', 'Blush'])

export interface RecolourCandidate {
  item: ClothingItem
  /** The colours the name says, when it names one other than the tag; null means "check the photo". */
  suggested: string[] | null
}

export function recolourCandidate(item: ClothingItem): RecolourCandidate | null {
  if (isSamplePiece(item)) return null
  const current = item.colour[0]
  const named = coloursFromName(item.name)
  if (named.length) {
    if (named[0] === current) return null
    const second = named[1] ?? item.colour.slice(1).find((colour) => colour !== named[0])
    return { item, suggested: second ? [named[0], second] : [named[0]] }
  }
  return current && STAND_INS.has(current) ? { item, suggested: null } : null
}

const REVIEWED_KEY = 'kloset-recolour-reviewed'

/** Pieces already looked at in the recolour review (on this device), so they aren't offered again. */
export function loadRecolourReviewed(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(REVIEWED_KEY) ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

export function markRecolourReviewed(ids: string[]): void {
  const reviewed = loadRecolourReviewed()
  for (const id of ids) reviewed.add(id)
  try { localStorage.setItem(REVIEWED_KEY, JSON.stringify([...reviewed].slice(-2000))) } catch { /* storage full or blocked */ }
}
