import { useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { Minus, Plus } from 'lucide-react'

const ITEM_PX = 64
// How far each number turns per slot from the centre, like the face of a drum.
const DEG_PER_ITEM = 22
const RAD_PER_ITEM = (DEG_PER_ITEM * Math.PI) / 180
const RADIUS = ITEM_PX / (2 * Math.tan(RAD_PER_ITEM / 2))
// Spring that carries the drum to its number: a touch under critical damping, so it lands with a small bounce.
const STIFFNESS = 260
const DAMPING = 26
// The centre number grows this much, and pops a little further each time it lands on a new one.
const CENTRE_GROWTH = 0.55
const POP = 0.18

/**
 * A horizontal scroll wheel for picking a whole number (used for age). Numbers sit
 * on a curved drum; the one in the centre grows and pops as it lands. It runs its
 * own physics (drag with momentum, then a spring to the nearest number), so arrow
 * keys, −/+, the mouse wheel and taps all respond immediately.
 */
export function AgeRuler({
  value,
  min,
  max,
  onChange,
  onEnter,
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  /** Enter on the wheel, e.g. to continue. */
  onEnter?: () => void
}) {
  const years = Array.from({ length: max - min + 1 }, (_, i) => min + i)
  const itemRefs = useRef<(HTMLSpanElement | null)[]>([])
  const wheelRef = useRef<HTMLDivElement>(null)
  // Position along the drum in slots (0 = min); a float while moving.
  const motion = useRef({ pos: value - min, target: value - min, vel: 0, pop: 0, committed: value })
  const drag = useRef<{ x: number; startPos: number; lastX: number; lastT: number; v: number; moved: boolean } | null>(null)
  const frame = useRef(0)
  const wheelRest = useRef(0)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const last = max - min
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // Place every number on the drum. Written straight to the DOM, so it runs at frame rate without re-rendering.
  const paint = useCallback(() => {
    const { pos, pop } = motion.current
    itemRefs.current.forEach((item, i) => {
      if (!item) return
      const offset = i - pos
      const angle = offset * RAD_PER_ITEM
      // Past a quarter turn a number is round the back of the drum.
      if (Math.abs(angle) >= Math.PI / 2) {
        item.style.visibility = 'hidden'
        return
      }
      const near = Math.max(0, 1 - Math.abs(offset))
      const scale = 1 + near * (CENTRE_GROWTH + pop * POP)
      item.style.visibility = 'visible'
      item.style.transform = `translateX(${RADIUS * Math.sin(angle)}px) translateZ(${-RADIUS * (1 - Math.cos(angle))}px) rotateY(${angle}rad) scale(${scale})`
      item.style.opacity = String(Math.max(0.12, 1 - Math.abs(offset) * 0.28))
    })
  }, [])

  const tick = useCallback((prevTime: number) => (time: number) => {
    const m = motion.current
    const dt = Math.min(0.032, (time - prevTime) / 1000)
    if (!drag.current) {
      if (reduceMotion) {
        m.pos = m.target
        m.vel = 0
      } else {
        m.vel += ((m.target - m.pos) * STIFFNESS - m.vel * DAMPING) * dt
        m.pos += m.vel * dt
      }
    }
    m.pop *= Math.pow(0.0005, dt) // fades out in about half a second

    const nearest = Math.round(Math.min(last, Math.max(0, m.pos))) + min
    if (nearest !== m.committed) {
      m.committed = nearest
      m.pop = 1
      onChangeRef.current(nearest)
    }
    paint()

    const settled = !drag.current && Math.abs(m.target - m.pos) < 0.001 && Math.abs(m.vel) < 0.001 && m.pop < 0.01
    if (settled) {
      m.pos = m.target
      m.pop = 0
      paint()
      frame.current = 0
      return
    }
    frame.current = requestAnimationFrame(tick(time))
  }, [last, min, paint, reduceMotion])

  const run = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame((t) => tick(t)(t))
  }, [tick])

  const goTo = useCallback((slot: number) => {
    motion.current.target = Math.min(last, Math.max(0, Math.round(slot)))
    run()
  }, [last, run])

  useEffect(() => {
    paint()
    // Focused on arrival, so the arrow keys work straight away.
    wheelRef.current?.focus({ preventScroll: true })
    return () => cancelAnimationFrame(frame.current)
  }, [paint])

  // A mouse wheel or trackpad turns the drum one number per notch.
  useEffect(() => {
    const el = wheelRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      wheelRest.current += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      const steps = Math.trunc(wheelRest.current / 40)
      if (!steps) return
      wheelRest.current -= steps * 40
      goTo(motion.current.target + steps)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [goTo])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const m = motion.current
    drag.current = { x: e.clientX, startPos: m.pos, lastX: e.clientX, lastT: e.timeStamp, v: 0, moved: false }
    m.vel = 0
    e.currentTarget.setPointerCapture(e.pointerId)
    run()
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    if (Math.abs(dx) > 4) d.moved = true
    // Rubber-band a little past either end.
    const raw = d.startPos - dx / ITEM_PX
    motion.current.pos = raw < 0 ? raw / 3 : raw > last ? last + (raw - last) / 3 : raw
    const dt = Math.max(1, e.timeStamp - d.lastT)
    d.v = 0.8 * (-(e.clientX - d.lastX) / ITEM_PX / dt * 1000) + 0.2 * d.v
    d.lastX = e.clientX
    d.lastT = e.timeStamp
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    if (!d.moved) {
      // A tap: turn to the number that was tapped (undoing the drum's curve).
      const rect = e.currentTarget.getBoundingClientRect()
      const fromCentre = Math.max(-0.99, Math.min(0.99, (e.clientX - rect.left - rect.width / 2) / RADIUS))
      goTo(motion.current.pos + Math.asin(fromCentre) / RAD_PER_ITEM)
      return
    }
    // Let go with momentum: carry on in the direction of the flick, then spring onto a number.
    motion.current.vel = 0
    goTo(motion.current.pos + d.v * 0.18)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      onEnter?.()
      return
    }
    const target = motion.current.target
    const next = {
      ArrowLeft: target - 1, ArrowDown: target - 1, ArrowRight: target + 1, ArrowUp: target + 1,
      PageDown: target - 5, PageUp: target + 5, Home: 0, End: last,
    }[e.key]
    if (next === undefined) return
    e.preventDefault()
    goTo(next)
  }

  const stepButton = 'flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full border border-text-primary/15 bg-surface text-text-primary transition-colors hover:border-text-primary/40 active:scale-95 disabled:opacity-30 disabled:hover:border-text-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow'

  return (
    <div className="flex select-none items-center gap-3 sm:gap-5">
      <button type="button" onClick={() => goTo(motion.current.target - 1)} disabled={value <= min} aria-label="Younger" className={stepButton}>
        <Minus size={16} />
      </button>

      <div
        ref={wheelRef}
        role="slider"
        tabIndex={0}
        aria-label="Age"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value} years`}
        aria-keyshortcuts="ArrowLeft ArrowRight"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative h-36 min-w-0 flex-1 cursor-grab touch-pan-y overflow-hidden rounded-3xl [perspective:800px] active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-butter-yellow"
      >
        {/* The selection band the centre number lands in. */}
        <div aria-hidden className="pointer-events-none absolute inset-y-4 left-1/2 w-28 -translate-x-1/2 rounded-3xl border border-text-primary/10 bg-surface shadow-soft" />
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 [transform-style:preserve-3d]">
          {years.map((year, i) => (
            <span
              key={year}
              ref={(node) => { itemRefs.current[i] = node }}
              className="absolute flex items-center justify-center font-display text-4xl font-medium tabular-nums leading-none text-text-primary [backface-visibility:hidden]"
              style={{ width: ITEM_PX, height: ITEM_PX, left: -ITEM_PX / 2, top: -ITEM_PX / 2, visibility: 'hidden' }}
            >
              {year}
            </span>
          ))}
        </div>
      </div>

      <button type="button" onClick={() => goTo(motion.current.target + 1)} disabled={value >= max} aria-label="Older" className={stepButton}>
        <Plus size={16} />
      </button>
    </div>
  )
}
