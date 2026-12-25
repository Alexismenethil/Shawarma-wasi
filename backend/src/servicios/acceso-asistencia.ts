import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { CookieOptions, Request, RequestHandler, Response } from 'express'
import { enTransaccion, prisma } from '../db.js'
import { env } from '../env.js'
import { ErrorNegocio } from '../errores.js'
import { cifrar, coincide, exigir } from './auth.js'
import { borrarFallos, comprobarAcceso, registrarFallo } from './limite-acceso.js'

const DISPOSITIVO = 'wasi_dispositivo_asistencia'
const SESION = 'wasi_sesion_asistencia'
const VIGENCIA_DISPOSITIVO = 30 * 86_400_000
const VIGENCIA_SESION = 12 * 3_600_000
const LIMITE_INTENTOS = 5
const BASE_COOKIE: CookieOptions = { httpOnly: true, sameSite: 'strict', path: '/api/asistencia' }
const TOKEN = /^[A-Za-z0-9_-]{43}$/
export const alAzar = () => randomBytes(32).toString('base64url')
export const hashDe = (valor: string) => createHash('sha256').update(valor).digest('hex')
export const pinConSecreto = (pin: string) => createHmac('sha256', env.JWT_SECRET).update(`pin-asistencia:${pin}`).digest('hex')

export function cookie(req: Request, nombre: string) {
  const par = req.get('cookie')?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${nombre}=`))
  const valor = par?.slice(nombre.length + 1)
  return valor && TOKEN.test(valor) ? hashDe(valor) : undefined
}

export function opcionesCookie(req: Request) {
  return { ...BASE_COOKIE, secure: env.esProduccion && (process.env.VERCEL === '1' || !['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) }
}

export function comprobarOrigen(req: Request) {
  const origen = req.get('origin')
  const host = req.get('host')
  if (origen ? !env.origenes.includes(origen) && origen !== `https://${host}` && origen !== `http://${host}` : req.get('sec-fetch-site') === 'cross-site') {
    throw new ErrorNegocio('La petición de Asistencia viene de otro sitio.', 403)
  }
}

const usuarioVisible = { activo: true, id: true, nombre: true, rol: true, sucursalId: true } as const

async function dispositivo(hash: string) {
  const d = await prisma.dispositivoAsistencia.findUnique({ where: { hash }, include: { usuario: { select: usuarioVisible } } })
  return d && d.venceEn.getTime() > Date.now() && d.usuario.activo && d.usuario.rol === 'ADMIN' ? d : null
}

export async function estadoAccesoAsistencia(req: Request) {
  const hash = cookie(req, DISPOSITIVO)
  const d = hash ? await dispositivo(hash) : null
  const bloqueado = !!d && d.fallos >= LIMITE_INTENTOS
  const sesion = cookie(req, SESION)
  return {
    habilitado: !!d,
    bloqueado,
    activa: !!d && !bloqueado && !!sesion && d.sesionHash === sesion && !!d.sesionHasta && d.sesionHasta.getTime() > Date.now(),
  }
}

export async function configurarPinAsistencia(req: Request, res: Response, pin: string, actual: string) {
  comprobarOrigen(req)
  const valor = alAzar()
  const anterior = cookie(req, DISPOSITIVO)
  const usuarioId = req.usuario!.id
  const llave = `configurar-pin-asistencia:${usuarioId}`
  const autorizado = await enTransaccion(async () => {
    const [u] = await prisma.$queryRaw<{ claveHash: string | null; activo: boolean; rol: string }[]>`
      SELECT "claveHash", activo, rol FROM "Usuario" WHERE id = ${usuarioId} FOR UPDATE`
    await comprobarAcceso(llave)
    if (!u?.activo || u.rol !== 'ADMIN' || !(await coincide(actual, u.claveHash))) {
      await registrarFallo(llave)
      return false
    }
    await borrarFallos(llave)
    if (anterior) await prisma.dispositivoAsistencia.deleteMany({ where: { hash: anterior } })
    await prisma.dispositivoAsistencia.create({
      data: { hash: hashDe(valor), usuarioId, pinHash: cifrar(pinConSecreto(pin)), venceEn: new Date(Date.now() + VIGENCIA_DISPOSITIVO) },
    })
    return true
  })
  if (!autorizado) throw new ErrorNegocio('La contraseña de administración no es correcta.', 403)
  res.clearCookie(SESION, opcionesCookie(req))
  res.cookie(DISPOSITIVO, valor, { ...opcionesCookie(req), maxAge: VIGENCIA_DISPOSITIVO })
  return { habilitado: true, bloqueado: false, activa: false }
}

export async function ingresarPinAsistencia(req: Request, res: Response, pin: string) {
  comprobarOrigen(req)
  const hash = cookie(req, DISPOSITIVO)
  if (!hash) throw new ErrorNegocio('Activa el PIN en este navegador con tu cuenta de administración.', 401)
  const valor = alAzar()
  const acceso = await enTransaccion(async () => {
    // Serializa los intentos en todos los procesos que atienden este navegador.
    await prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${hash}, 0))`
    const d = await dispositivo(hash)
    if (!d) return 'sin-dispositivo'
    if (d.fallos >= LIMITE_INTENTOS) return 'bloqueado'
    if (!(await coincide(pinConSecreto(pin), d.pinHash))) {
      const bloquear = d.fallos + 1 >= LIMITE_INTENTOS
      await prisma.dispositivoAsistencia.update({
        where: { hash }, data: { fallos: { increment: 1 }, ...(bloquear && { sesionHash: null, sesionHasta: null }) },
      })
      return bloquear ? 'bloqueado' : 'pin-incorrecto'
    }
    await prisma.dispositivoAsistencia.update({
      where: { hash }, data: { fallos: 0, sesionHash: hashDe(valor), sesionHasta: new Date(Date.now() + VIGENCIA_SESION) },
    })
    return 'aceptado'
  })
  if (acceso === 'bloqueado') throw new ErrorNegocio('PIN bloqueado. Entra con tu contraseña para configurarlo de nuevo.', 429)
  if (acceso === 'sin-dispositivo') throw new ErrorNegocio('Activa el PIN en este navegador con tu cuenta de administración.', 401)
  if (acceso === 'pin-incorrecto') throw new ErrorNegocio('PIN de Asistencia incorrecto.', 401)

  res.cookie(SESION, valor, { ...opcionesCookie(req), maxAge: VIGENCIA_SESION })
  return { habilitado: true, bloqueado: false, activa: true }
}

export async function quitarPinAsistencia(req: Request, res: Response) {
  comprobarOrigen(req)
  const hash = cookie(req, DISPOSITIVO)
  if (hash) await prisma.dispositivoAsistencia.deleteMany({ where: { hash } })
  res.clearCookie(DISPOSITIVO, opcionesCookie(req))
  res.clearCookie(SESION, opcionesCookie(req))
  return { habilitado: false, bloqueado: false, activa: false }
}

export async function salirPinAsistencia(req: Request, res: Response) {
  comprobarOrigen(req)
  const hash = cookie(req, DISPOSITIVO)
  const sesionHash = cookie(req, SESION)
  if (hash && sesionHash) await prisma.dispositivoAsistencia.updateMany({ where: { hash, sesionHash }, data: { sesionHash: null, sesionHasta: null } })
  res.clearCookie(SESION, opcionesCookie(req))
  return { ok: true }
}

const admin = exigir('ADMIN')

/** Este permiso se da exclusivamente a la ruta que registra una marcación. */
export const puedeMarcarAsistencia: RequestHandler = async (req, res, next) => {
  if (req.get('authorization')) return admin(req, res, next)
  comprobarOrigen(req)
  const hash = cookie(req, DISPOSITIVO)
  const sesion = cookie(req, SESION)
  const d = hash && sesion ? await dispositivo(hash) : null
  if (!d || d.fallos >= LIMITE_INTENTOS || d.sesionHash !== sesion || !d.sesionHasta || d.sesionHasta.getTime() <= Date.now()) {
    throw new ErrorNegocio('Tu acceso de Asistencia terminó. Ingresa de nuevo.', 401)
  }
  const { id, nombre, rol, sucursalId } = d.usuario
  req.usuario = { id, nombre, rol, sucursalId }
  next()
}
