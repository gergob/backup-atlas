import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

// The phone layout (docs/design/phone.md) is for windows under 640 px wide: the same line as
// Tailwind's `max-sm:` and the sheets in index.css.
const query = window.matchMedia('(width < 40rem)')
const subscribe = (changed: () => void) => {
  query.addEventListener('change', changed)
  return () => query.removeEventListener('change', changed)
}
export const usePhone = () => useSyncExternalStore(subscribe, () => query.matches)

const OPEN_SHEET = '[data-slot=dialog-content][data-state=open], [data-slot=dropdown-menu-content][data-state=open]'

// Closes the sheet or menu on top, as Escape would: one that's busy stays. False when none is open.
export function closeTopSheet() {
  if (!document.querySelector(OPEN_SHEET)) return false
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  return true
}

// Lets any sheet be pulled down by its top edge to close it.
export function useSheetDrag(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    let sheet: HTMLElement | null = null
    let from = 0
    let moved = 0
    const start = (e: TouchEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>('[data-slot=dialog-content]:not(.phone-page)')
      const y = e.touches[0].clientY
      sheet = el && el.scrollTop <= 0 && y - el.getBoundingClientRect().top < 40 ? el : null
      from = y
      moved = 0
    }
    const move = (e: TouchEvent) => {
      if (!sheet) return
      e.preventDefault() // or the page behind would scroll
      moved = Math.max(0, e.touches[0].clientY - from)
      sheet.style.translate = `0 ${moved}px`
    }
    const end = () => {
      const el = sheet
      sheet = null
      if (!el) return
      if (moved > 80) closeTopSheet()
      requestAnimationFrame(() => {
        if (el.dataset.state === 'open') el.style.translate = ''
      })
    }
    document.addEventListener('touchstart', start, { passive: true })
    document.addEventListener('touchmove', move, { passive: false })
    document.addEventListener('touchend', end)
    document.addEventListener('touchcancel', end)
    return () => {
      document.removeEventListener('touchstart', start)
      document.removeEventListener('touchmove', move)
      document.removeEventListener('touchend', end)
      document.removeEventListener('touchcancel', end)
    }
  }, [enabled])
}

const PAGE = 150
const tops = new Map<string, number>() // how far each screen was scrolled, until a reload

// A screen that scrolls on its own and is where it was left when coming back to it. Its rows are
// added as it scrolls: `shown` of `total`, which is 0 until they're on screen. Render it with a key
// per screen.
export function useKeptList(key: string, total: number, reveal = -1) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(PAGE)
  // Rows are at least 40 px tall, so this many fill the screen that was left, or reach the row to show.
  const [needed] = useState(() => Math.ceil((tops.get(key) ?? 0) / 40) + PAGE)
  const count = Math.min(total, Math.max(shown, needed, reveal + PAGE))
  const ready = total > 0
  useLayoutEffect(() => {
    if (ready && ref.current) ref.current.scrollTop = tops.get(key) ?? 0
  }, [key, ready])
  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    const el = e.currentTarget
    if (!ready || e.target !== el) return
    tops.set(key, el.scrollTop)
    if (count < total && el.scrollHeight - el.scrollTop - el.clientHeight < 1200) setShown(count + PAGE)
  }
  return { ref, onScroll, shown: count }
}

// The next visit to a screen starts at its top.
export const forgetScroll = (key: string) => void tops.delete(key)
