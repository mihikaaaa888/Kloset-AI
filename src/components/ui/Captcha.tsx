import { useEffect, useRef, useState } from 'react'

// Cloudflare Turnstile on sign up, sign in and password reset. Supabase checks the
// token (Auth → Attack Protection). No site key → nothing renders and no token is sent.
export const CAPTCHA_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ''

interface TurnstileApi {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  remove: (widgetId: string) => void
}

declare global {
  interface Window { turnstile?: TurnstileApi }
}

let scriptLoad: Promise<TurnstileApi> | null = null
function loadTurnstile(): Promise<TurnstileApi> {
  scriptLoad ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not start')))
    script.onerror = () => { scriptLoad = null; reject(new Error('Turnstile script failed to load')) }
    document.head.appendChild(script)
  })
  return scriptLoad
}

/** A token works once: give this a new `key` after each attempt to get a fresh one. */
export function Captcha({ onToken }: { onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!CAPTCHA_SITE_KEY) return
    let widgetId: string | null = null
    let cancelled = false
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !box.current) return
        widgetId = turnstile.render(box.current, {
          sitekey: CAPTCHA_SITE_KEY,
          theme: 'auto',
          callback: (token: string) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'error-callback': () => onTokenRef.current(null),
        })
      })
      .catch((error: unknown) => {
        console.warn('[captcha] could not load', error)
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      if (widgetId) window.turnstile?.remove(widgetId)
    }
  }, [])

  if (!CAPTCHA_SITE_KEY) return null
  if (failed) return <p className="text-center text-xs text-text-muted">The security check couldn’t load. Check your connection and reload the page.</p>
  return <div ref={box} className="flex min-h-[65px] justify-center" />
}
