import { clsx } from 'clsx'
import { useItemImage } from '@/hooks/useItemImage'
import { localDateKey } from '@/lib/tripPlanner'
import type { ClothingItem } from '@/types'

// Small pieces shared by Pack for a trip and Home's trip card.

/** "YYYY-MM-DD" plus n days. */
export function addDays(dateKey: string, n: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  return localDateKey(new Date(y, m - 1, d + n))
}

/** "Fri 20 Dec". */
export function shortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}

/** "20–24 Dec". */
export function dateRange(start: string, days: number): string {
  const [y, m, d] = start.split('-').map(Number)
  const first = new Date(y, m - 1, d)
  const last = new Date(y, m - 1, d + days - 1)
  const sameMonth = first.getMonth() === last.getMonth()
  const lastText = last.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return sameMonth ? `${first.getDate()}–${lastText}` : `${first.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – ${lastText}`
}

export function Thumb({ item, small = false }: { item: ClothingItem; small?: boolean }) {
  const url = useItemImage(item)
  return (
    <span className={clsx('flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl bg-warm-cream', small && 'rounded-xl')}>
      {url ? <img src={url} alt={item.name} loading="lazy" className="h-full w-full object-contain" /> : <span className="px-1 text-center text-[10px] leading-tight text-text-muted">{item.name}</span>}
    </span>
  )
}

export function Chip({ children, on, onClick }: { children: React.ReactNode; on: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={clsx('rounded-full border px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow', on ? 'border-dark-purple bg-dark-purple text-butter-yellow shadow-soft' : 'border-text-primary/15 bg-surface text-text-primary hover:border-text-primary/40')}>{children}</button>
}
