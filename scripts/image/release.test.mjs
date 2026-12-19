// The release script with a pretend docker and npm that only write down what they are asked: nothing is built or pushed.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, beforeEach, test } from 'node:test'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-release-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const [repo, bin, log] = ['repo', 'bin', 'log'].map((n) => path.join(dir, n))
const NAME = 'registry.example/someone/backup-atlas'
const PUSH = ['--push', NAME, '--source', 'https://example.com/someone/backup-atlas']

const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: repo, stdio: 'pipe' })
function setVersion(version) {
  fs.writeFileSync(path.join(repo, 'server/package.json'), JSON.stringify({ version }))
  git('add', '-A')
  git('commit', '-qm', version)
}
function release(args, env = {}) {
  fs.rmSync(log, { force: true })
  const { status, stdout, stderr } = spawnSync('bash', ['scripts/image/release.sh', ...args], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOG: log, ...env },
  })
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []
  return { status, out: stdout + stderr, calls, pushes: calls.filter((c) => /^docker (push|.*--push)/.test(c)) }
}

beforeEach(() => {
  for (const d of [repo, bin, log]) fs.rmSync(d, { recursive: true, force: true })
  for (const d of ['scripts/image', 'server']) fs.mkdirSync(path.join(repo, d), { recursive: true })
  fs.mkdirSync(bin)
  fs.copyFileSync(path.join(import.meta.dirname, 'release.sh'), path.join(repo, 'scripts/image/release.sh'))
  fs.writeFileSync(path.join(repo, 'scripts/image/check.mjs'), "import fs from 'node:fs'\nfs.appendFileSync(process.env.LOG, `check ${process.argv.slice(2).join(' ')}\\n`)\nif (process.env.BAD_IMAGE) process.exit(1)\n")
  // "manifest inspect" answers whether the version is in the registry already. PUBLISHED: from which time asked it is.
  fs.writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\necho "docker $*" >> "$LOG"\nif [ "$1" = manifest ]; then\n  [ "$(grep -c "docker manifest" "$LOG")" -ge "${PUBLISHED:-9}" ] && exit 0\n  echo "${ANSWER:-manifest unknown}" >&2; exit 1\nfi\n[ "$1 $2" = "push $FAILS" ] && exit 1\nexit 0\n', { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\necho "npm $*" >> "$LOG"\nexit ${BAD_TESTS:-0}\n', { mode: 0o755 })
  git('init', '-q')
  setVersion('1.2.3')
})

test('without --push it tests, builds and checks both kinds of computer, and uploads nothing', () => {
  const { status, calls, pushes, out } = release([])
  assert.equal(status, 0, out)
  assert.ok(calls.includes('npm test'))
  const build = calls.find((c) => c.includes('buildx build'))
  assert.match(build, /--platform linux\/amd64,linux\/arm64/)
  assert.match(build, /backup-atlas:1\.2\.3/)
  assert.deepEqual(calls.filter((c) => c.startsWith('check')), ['check backup-atlas:1.2.3 linux/amd64', 'check backup-atlas:1.2.3 linux/arm64'])
  assert.deepEqual(pushes, [])
})

test('with --push the tested image goes up as its version and as latest', () => {
  git('tag', 'v1.2.3')
  const { status, pushes, out } = release(PUSH)
  assert.equal(status, 0, out)
  assert.deepEqual(pushes, [`docker push ${NAME}:1.2.3`, `docker push ${NAME}:latest`])
})

test('a trial version such as 2.0.0-beta.1 does not become latest', () => {
  setVersion('2.0.0-beta.1')
  git('tag', 'v2.0.0-beta.1')
  assert.deepEqual(release(PUSH).pushes, [`docker push ${NAME}:2.0.0-beta.1`])
})

test('nothing goes up when something is wrong', () => {
  const refused = (why, args = PUSH, env = {}) => {
    const { status, pushes, out } = release(args, env)
    assert.notEqual(status, 0)
    assert.match(out, why)
    assert.deepEqual(pushes, [])
  }
  refused(/tag v1\.2\.3/) // no tag
  git('tag', 'v1.2.3')
  refused(/already/, PUSH, { PUBLISHED: '1' })
  refused(/already/, PUSH, { PUBLISHED: '2' }) // by someone else, while it was being built
  refused(/timeout/, PUSH, { ANSWER: 'net/http: timeout' }) // it may be there
  refused(/--first/, PUSH, { ANSWER: 'denied' })
  refused(/already/, [...PUSH, '--first'], { PUBLISHED: '1' })
  refused(/./, PUSH, { BAD_TESTS: '1' })
  refused(/./, PUSH, { BAD_IMAGE: '1' })
  refused(/--source/, ['--push', NAME])
  refused(/registry/, ['--push', '[YOUR REGISTRY]/backup-atlas', ...PUSH.slice(2)])
  refused(/registry/, ['--push', `${NAME}:1.2.3`, ...PUSH.slice(2)])
  refused(/registry/, ['--push'])
  refused(/unknown/, ['--publish'])
  fs.writeFileSync(path.join(repo, 'new.txt'), '')
  refused(/not committed/)
  fs.rmSync(path.join(repo, 'new.txt'))
  git('commit', '-qm', 'later', '--allow-empty')
  refused(/tag v1\.2\.3/) // the tag is on an older commit
})

test('a registry that answers "denied" for a name that is new is fine with --first', () => {
  git('tag', 'v1.2.3')
  assert.equal(release([...PUSH, '--first'], { ANSWER: 'denied' }).pushes.length, 2)
})

test('a fix for an older version does not become latest', () => {
  for (const tag of ['v1.2.3', 'v1.10.0', 'v2.0.0-beta.1']) git('tag', tag)
  assert.deepEqual(release(PUSH).pushes, [`docker push ${NAME}:1.2.3`])
  git('tag', '-d', 'v1.10.0')
  assert.equal(release(PUSH).pushes.length, 2) // a trial of the next one doesn't count
})

test('when only "latest" fails, it says how to finish', () => {
  git('tag', 'v1.2.3')
  const { status, out } = release(PUSH, { FAILS: `${NAME}:latest` })
  assert.notEqual(status, 0)
  assert.ok(out.includes(`docker buildx imagetools create -t ${NAME}:latest ${NAME}:1.2.3`), out)
})
