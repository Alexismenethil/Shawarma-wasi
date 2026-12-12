// Producción: node --env-file=.env.deploy.local backend/scripts/respaldo.mjs
import path from 'node:path'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { spawn, spawnSync } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { config as cargarEnv } from 'dotenv'

const RAIZ = path.resolve(import.meta.dirname, '..', '..')
cargarEnv({ path: path.join(RAIZ, '.env'), quiet: true })
const origen = process.env.DIRECT_URL || process.env.DATABASE_URL
if (!origen) throw new Error('Falta DIRECT_URL o DATABASE_URL.')
const url = new URL(origen)
if (url.hostname.includes('-pooler.')) throw new Error('Usa la conexión directa de Postgres (DIRECT_URL) para el respaldo.')
const password = decodeURIComponent(url.password)
url.password = ''
if (!url.searchParams.has('connect_timeout')) url.searchParams.set('connect_timeout', '20')

const ahora = new Date().toISOString().replaceAll(':', '-')
const carpeta = path.join(RAIZ, 'respaldos')
await mkdir(carpeta, { recursive: true, mode: 0o700 })
const temporal = await mkdtemp(path.join(carpeta, '.respaldo-'))
const parcial = path.join(temporal, 'wasi.dump')
const archivo = path.join(carpeta, `wasi-${ahora}.dump`)

const local = spawnSync('pg_dump', ['--version'], { stdio: 'ignore' }).status === 0
if (!local && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) url.hostname = 'host.docker.internal'
const args = ['-Fc', '--dbname', url.toString()]
const entorno = { ...process.env, ...(password && { PGPASSWORD: password }) }
const proceso = local
  ? spawn('pg_dump', args, { env: entorno, stdio: ['ignore', 'pipe', 'inherit'] })
  : spawn('docker', ['run', '--rm', '-e', 'PGPASSWORD', 'postgres:18', 'pg_dump', ...args], { env: entorno, stdio: ['ignore', 'pipe', 'inherit'] })

try {
  const [codigo] = await Promise.all([
    new Promise((resolver, rechazar) => { proceso.once('error', rechazar); proceso.once('close', resolver) }),
    pipeline(proceso.stdout, createWriteStream(parcial, { flags: 'wx', mode: 0o600 })),
  ])
  if (codigo !== 0) throw new Error('pg_dump no pudo completar el respaldo. Comprueba la conexión y la versión de pg_dump.')
  const { size } = await stat(parcial)
  if (!size) throw new Error('El respaldo está vacío.')
  await rename(parcial, archivo)
  console.log(`Respaldo: ${path.relative(RAIZ, archivo)} (${(size / 1024).toFixed(0)} KiB)`)
} finally {
  if (proceso.exitCode === null && proceso.signalCode === null) proceso.kill()
  await rm(temporal, { recursive: true, force: true })
}
