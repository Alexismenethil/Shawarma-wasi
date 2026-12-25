import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Request, Response } from 'express'
import { prisma } from '../db.js'
import { env } from '../env.js'
import { ErrorNegocio } from '../errores.js'
import { alAzar, cookie, hashDe, opcionesCookie, pinConSecreto } from './acceso-asistencia.js'
import { coincide } from './auth.js'
import { borrarFallos, comprobarAcceso, registrarFallo } from './limite-acceso.js'
import { general, horarioDeMarca } from './asistencia.js'
import { TURNOS_ASISTENCIA, TIPOS_MARCA_ASISTENCIA, type Horario } from '@wasi/shared'

const PERSONAL = 'wasi_personal'
const visor = (id: number) => 'wasi_visor_' + id
const mes = 30 * 86400000
// Mismo coste de comparación para DNI desconocido, sin scrypt al iniciar la API.
const sustituto = '00'.repeat(16) + ':' + '00'.repeat(32)
const seleccionar = { id: true, nombre: true }
export async function sucursal(id: number) {
  const local = await prisma.sucursal.findUnique({ where: { id, activa: true }, select: seleccionar })
  if (!local) throw new ErrorNegocio('Sucursal no disponible.')
  return local
}

export async function preparar(id: number) {
  await sucursal(id)
  const clave = alAzar()
  const data = { enlace: hashDe(clave), hasta: new Date(Date.now() + 300000) }
  await prisma.visorAsistencia.upsert({ where: { sucursalId: id }, create: { ...data, sucursalId: id }, update: data })
  return { clave }
}

export async function activar(req: Request, res: Response, sucursalId: number, clave: string) {
  const valor = alAzar()
  const r = await prisma.visorAsistencia.updateMany({
    where: { sucursalId, enlace: hashDe(clave), hasta: { gt: new Date() } },
    data: { dispositivo: hashDe(valor), enlace: null, hasta: null },
  })
  if (!r.count) throw new ErrorNegocio('Enlace usado o vencido. Solicita uno nuevo al administrador.', 403)
  res.cookie(visor(sucursalId), valor, { ...opcionesCookie(req), maxAge: 12 * mes })
}

// Solo se persiste la vinculación. Cada QR se verifica con la hora del servidor.
function firma(texto: string, dispositivo: string) {
  return createHmac('sha256', env.JWT_SECRET).update('visor:' + dispositivo + ':' + texto).digest('base64url')
}

export async function emitir(req: Request, sucursalId: number) {
  const dispositivo = cookie(req, visor(sucursalId))
  if (!dispositivo || !await prisma.visorAsistencia.findUnique({ where: { sucursalId, dispositivo } })) {
    throw new ErrorNegocio('Este visor no está vinculado. Abre un enlace nuevo de Administración.', 403)
  }
  const local = await sucursal(sucursalId)
  // Una sola consulta del visor cubre diez minutos. La clave nunca sale del servidor.
  const inicio = Date.now()
  const intervalo = 118000
  const codigos = Array.from({ length: 5 }, (_, i) => {
    const texto = sucursalId + '.' + (inicio + i * intervalo + 120000)
    return texto + '.' + firma(texto, dispositivo)
  })
  return { local, codigos, intervalo }
}

export async function verificar(codigo: string) {
  const [id, vence, sello] = codigo.split('.')
  const error = new ErrorNegocio('El QR venció o cambió. Escanea el de la pantalla otra vez.', 410)
  const ahora = Date.now()
  if (+vence <= ahora || +vence > ahora + 120000) throw error
  const v = await prisma.visorAsistencia.findUnique({ where: { sucursalId: +id } })
  if (!v?.dispositivo || !timingSafeEqual(Buffer.from(sello), Buffer.from(firma(id + '.' + vence, v.dispositivo)))) throw error
  return sucursal(+id)
}

export async function entrar(req: Request, res: Response, dni: string, pin: string, ip: string) {
  const claves = ['personal:' + dni, 'acceso-personal:' + ip]
  await Promise.all(claves.map(comprobarAcceso))
  const p = await prisma.trabajadorAsistencia.findUnique({ where: { dni, activo: true } })
  const valido = await coincide(pinConSecreto(pin), p?.pinHash ?? sustituto)
  if (!p?.pinHash || !valido) {
    await Promise.all(claves.map(registrarFallo))
    throw new ErrorNegocio('Verifica tu DNI y PIN personal.', 401)
  }
  await borrarFallos(claves[0])
  const valor = alAzar()
  await prisma.trabajadorAsistencia.update({
    where: { dni, activo: true, pinHash: p.pinHash },
    data: { sesion: hashDe(valor), vence: new Date(Date.now() + mes) },
  })
  res.cookie(PERSONAL, valor, { ...opcionesCookie(req), maxAge: mes })
}

export async function salir(req: Request, res: Response) {
  const sesion = cookie(req, PERSONAL)
  if (sesion) await prisma.trabajadorAsistencia.updateMany({ where: { sesion }, data: { sesion: null, vence: null } })
  res.clearCookie(PERSONAL, opcionesCookie(req))
}

export async function identidad(req: Request) {
  const sesion = cookie(req, PERSONAL)
  const p = sesion && await prisma.trabajadorAsistencia.findUnique({
    where: { sesion, activo: true, vence: { gt: new Date() } },
    select: { id: true, nombre: true, dni: true, horario: true },
  })
  if (!p) throw new ErrorNegocio('Ingresa con tu DNI y PIN.', 401)
  return { ...p, sesion }
}

export async function opciones(req: Request, codigo: string) {
  const p = await identidad(req)
  const local = await verificar(codigo)
  const horario = (p.horario as Horario | null) ?? await general()
  const ahora = new Date()
  const posibles = TURNOS_ASISTENCIA.filter(t => horario[t].activo).flatMap(turno =>
    TIPOS_MARCA_ASISTENCIA.map(tipo => {
      const { fecha } = horarioDeMarca(ahora, turno, tipo, horario)
      const hora = horario[turno][tipo === 'INGRESO' ? 'ingreso' : 'salida']
      const distancia = Math.abs(Date.parse(fecha + 'T' + hora + ':00-05:00') - ahora.getTime())
      return { turno, tipo, fecha, hora, distancia }
    }))
  const marcas = await prisma.marcaAsistencia.findMany({
    where: { trabajadorId: p.id, fecha: { in: posibles.map(o => new Date(o.fecha)) } },
    select: { turno: true, tipo: true, fecha: true },
  })
  const pendientes = posibles.filter(o => !marcas.some(m =>
    m.turno === o.turno && m.tipo === o.tipo && m.fecha.toISOString().startsWith(o.fecha)))
  const abiertas = pendientes.filter(o => o.tipo === 'SALIDA' && marcas.some(m =>
    m.turno === o.turno && m.tipo === 'INGRESO' && m.fecha.toISOString().startsWith(o.fecha)))
  const sugerida = (abiertas.length ? abiertas : [...pendientes]).sort((a,b) => a.distancia - b.distancia)[0]
  const locales = await prisma.sucursal.findMany({ where: { activa: true }, select: seleccionar, orderBy: { nombre: 'asc' } })
  return { nombre: p.nombre, trabajadorId: p.id, local, locales, pendientes, indice: pendientes.indexOf(sugerida) }
}
