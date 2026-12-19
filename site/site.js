// The copy button on the compose file, and what is counted besides page views (docs/design/landing.md, Analytics).
// Umami may be slow, blocked or missing: the page works the same without it.
let loaded = false
window.addEventListener('load', () => (loaded = true))
const count = (event, data) => {
  const send = () => window.umami?.track(event, data)
  if (loaded || window.umami) send()
  else window.addEventListener('load', send)
}

// Umami calls this before it sends anything (data-before-send). Links from social networks and ads carry an id of the
// click, which Umami would keep: of the address only the page and its utm_ tags go out, and the language doesn't.
function cleanVisit(type, { language, ...visit }) {
  if (visit.url) {
    const url = new URL(visit.url, window.location.href)
    for (const key of [...url.searchParams.keys()]) if (!key.startsWith('utm_')) url.searchParams.delete(key)
    visit.url = url.href
  }
  if (visit.referrer) {
    const from = new URL(visit.referrer, window.location.href)
    visit.referrer = from.origin + from.pathname
  }
  return visit
}

const home = document.getElementById('faq') !== null

const compose = document.querySelector('.compose')
if (compose) {
  const block = compose.querySelector('pre')
  const copied = (how) => count('copy-compose', { page: home ? 'home' : 'install', how })
  block.addEventListener('copy', () => copied('keys'))
  // Browsers have no clipboard on plain http, except on localhost.
  if (navigator.clipboard) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = 'Copy'
    button.ariaLive = 'polite'
    let timer
    button.addEventListener('click', async () => {
      // On the home page the commands to start follow the file.
      const file = block.textContent.split(/\n+\$ /)[0] + '\n'
      try {
        await navigator.clipboard.writeText(file)
      } catch {
        return // not allowed: it can still be selected by hand
      }
      button.textContent = 'Copied'
      clearTimeout(timer)
      timer = setTimeout(() => (button.textContent = 'Copy'), 2000)
      copied('button')
    })
    compose.append(button)
  }
}

if (home) {
  const names = new Map(['planning', 'safety', 'install', 'faq'].map((id) => [document.querySelector(`#${id} h2`), id]))
  // In view for a second: a click in the menu scrolls past the others.
  const timers = new Map()
  const observer = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      clearTimeout(timers.get(target))
      if (!isIntersecting) continue
      timers.set(target, setTimeout(() => {
        observer.unobserve(target)
        count('reach', { section: names.get(target) })
      }, 1000))
    }
  })
  for (const heading of names.keys()) observer.observe(heading)

  for (const details of document.querySelectorAll('#faq details')) {
    details.addEventListener('toggle', () => {
      if (details.open) count('faq-open', { question: details.dataset.question })
    })
  }
}
