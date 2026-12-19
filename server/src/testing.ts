// Test setup: a throwaway catalog without a login. Import this before anything that opens the
// database (db.ts reads DATA_DIR when it loads).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after } from 'node:test'

export const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-atlas-test-'))
process.env.DATA_DIR = dir
delete process.env.APP_USERNAME
delete process.env.APP_PASSWORD
delete process.env.HTTPS_ONLY
delete process.env.BIND
delete process.env.PROXY_ADDRESS
after(() => fs.rmSync(dir, { recursive: true, force: true }))
