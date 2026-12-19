import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import App from '@/App'
import { Logo } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, SIGNED_OUT_EVENT, type Session } from '@/lib/api'

// Shows the login screen until there is a session, then the app.
export function AuthGate() {
  const [session, setSession] = useState<Session | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.session().then(setSession, (e: Error) => setError(e.message))
    const signedOut = () => setSession((s) => s && { ...s, signed_in: false })
    window.addEventListener(SIGNED_OUT_EVENT, signedOut)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, signedOut)
  }, [])

  if (error) {
    return (
      <Centered>
        <p className="text-sm text-destructive">Couldn't reach the server: {error}</p>
      </Centered>
    )
  }
  if (!session) {
    return (
      <Centered>
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </Centered>
    )
  }
  if (!session.signed_in) {
    return <LoginScreen onSignedIn={() => setSession({ ...session, signed_in: true })} />
  }
  return (
    <App
      onSignOut={
        session.auth_enabled
          ? async () => {
              await api.logout().catch(() => {})
              setSession({ ...session, signed_in: false })
            }
          : undefined
      }
    />
  )
}

function LoginScreen({ onSignedIn }: { onSignedIn: () => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.login(username, password)
      onSignedIn()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Centered>
      <form
        onSubmit={submit}
        className="grid w-full max-w-sm gap-4 rounded-[14px] border bg-card p-8 max-sm:px-5 max-sm:py-7 shadow-[0_1px_3px_rgba(24,24,27,0.06)]"
      >
        <div className="mb-2 flex flex-col items-center gap-3 text-center">
          <Logo size={44} />
          <div>
            <h1 className="text-xl font-bold tracking-[-0.02em]">Backup Atlas</h1>
            <p className="mt-1 text-muted-foreground">Sign in to your disc catalog</p>
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="username">Username</Label>
          <Input
            className="h-10 rounded-[10px] max-sm:h-12"
            id="username"
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">Password</Label>
          <Input
            className="h-10 rounded-[10px] max-sm:h-12"
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button
          type="submit"
          className="mt-1 h-10 rounded-[10px] max-sm:h-12 max-sm:text-[15px] font-semibold hover:bg-primary-hover"
          disabled={busy || !username || !password}
        >
          {busy && <Loader2 className="animate-spin" />} Sign in
        </Button>
      </form>
    </Centered>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-dvh items-center justify-center p-4">{children}</div>
}
