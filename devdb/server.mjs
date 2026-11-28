// Development-only stand-in for the Docker Postgres container.
// Runs real Postgres 17 compiled to WASM (PGlite) in memory, loads the same
// schema/audit/seed scripts, and speaks the Postgres wire protocol on :55432.
// Data resets on every restart. Roles/grants (03_roles.sh) are not applied:
// connections run as the PGlite superuser. Use Docker for anything beyond a demo.
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.DEVDB_PORT ?? 55432)
const initDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'backend', 'db', 'init')

// psql meta-commands (\set …) aren't SQL; strip them.
const load = (f) => readFileSync(join(initDir, f), 'utf8')
  .split('\n').filter((l) => !l.trimStart().startsWith('\\')).join('\n')

const db = await PGlite.create()
await db.exec("SET TimeZone = 'UTC'")
for (const f of ['01_schema.sql', '02_audit.sql', '04_seed.sql']) {
  await db.exec(load(f))
  console.log(`devdb: loaded ${f}`)
}

const server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1', maxConnections: 10 })
await server.start()
console.log(`devdb: READY on postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres (ssl disabled)`)

const stop = async () => { await server.stop(); await db.close(); process.exit(0) }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
