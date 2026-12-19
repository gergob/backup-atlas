// Light, dark, or follow the system. The choice is kept in this browser.
// index.html applies it before the first paint (same key) so the page doesn't flash.
export type ThemeChoice = 'system' | 'light' | 'dark'

const KEY = 'whereisit:theme'
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

export function getTheme(): ThemeChoice {
  const saved = localStorage.getItem(KEY)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

function apply() {
  const choice = getTheme()
  const dark = choice === 'dark' || (choice === 'system' && darkQuery.matches)
  document.documentElement.classList.toggle('dark', dark)
}

export function setTheme(choice: ThemeChoice) {
  if (choice === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, choice)
  apply()
}

// Applies the saved choice and keeps following the system while on "system".
export function initTheme() {
  apply()
  darkQuery.addEventListener('change', apply)
}
