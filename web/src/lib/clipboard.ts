// The Clipboard API needs HTTPS (or localhost); on plain HTTP fall back to a hidden textarea.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    // Inside an open dialog: it takes the focus back from anything outside it, and nothing is copied.
    const dialogs = document.querySelectorAll('[data-slot=dialog-content][data-state=open]')
    ;(dialogs[dialogs.length - 1] ?? document.body).append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  }
}
