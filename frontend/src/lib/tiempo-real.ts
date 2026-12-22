import { useEffect, useRef, useSyncExternalStore } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { Cambio } from '@wasi/shared'
import { alGuardar, URL_API } from './api'
import { sesionActual, useSesion, guardarSesion } from './sesion'
import { sucursalPedida, useVista } from './sucursal'

/** Una conexión por pestaña. Vercel usa consultas cortas y avisos persistidos. */
export const CONSULTA = import.meta.env.VITE_SINCRONIZACION === 'consulta'
const visible = () => document.visibilityState !== 'hidden'
export const TODO: Cambio = { mesas: true, cocina: true, carta: true, ajustes: true, caja: true }
let socket: Socket | null = null
let claveActual: string | null = null
let conectado = false
let cancelar: (() => void) | null = null
let suscripciones = 0
const oyentesEstado = new Set<() => void>()
const oyentesCambio = new Set<(c: Cambio) => void>()
const emitir = (c: Cambio) => oyentesCambio.forEach((o) => o(c))

function estado(valor: boolean) {
  if (conectado === valor) return
  conectado = valor
  oyentesEstado.forEach((o) => o())
}

function asegurarConexion() {
  const token = sesionActual()?.token ?? null
  const sucursal = sucursalPedida()
  const clave = token && `${token}|${sucursal ?? 'todas'}`
  if (clave === claveActual) return
  cerrarConexion()
  claveActual = clave
  if (!token) return
  if (CONSULTA) {
    cancelar = consultar(token, sucursal)
    return
  }
  socket = io(URL_API || undefined, { auth: { token, sucursal }, transports: ['websocket'] })
  socket.on('connect', () => { estado(true); emitir(TODO) })
  socket.on('disconnect', () => estado(false))
  socket.on('cambio', emitir)
}

function cerrarConexion() {
  cancelar?.()
  cancelar = null
  socket?.disconnect()
  socket = null
  claveActual = null
  estado(false)
}

interface Lote {
  cursor: string
  cambios: { id: string; cambio: Cambio }[]
  recargar: boolean
  mas?: boolean
}

/**
 * Cada cuánto se pregunta, según lo que pasó en la pestaña. Cada consulta gasta
 * procesador del plan de Vercel, que es limitado: con movimiento se pregunta
 * seguido y en la calma se espacia. La cocina nadie la toca y tiene que sonar
 * sola, así que siempre pregunta más seguido que las demás.
 */
const RITMOS = [
  { calmaMs: 60 * 60_000, cocina: 30_000, resto: 60_000 },
  { calmaMs: 10 * 60_000, cocina: 15_000, resto: 30_000 },
  { calmaMs: 2 * 60_000, cocina: 10_000, resto: 15_000 },
]
const CON_MOVIMIENTO = { cocina: 5_000, resto: 8_000 }
/** Aunque no lleguen avisos, cada tanto se vuelve a pedir todo, por si acaso. */
const REPASO_MS = 10 * 60_000

function ritmo(calma: number) {
  const r = RITMOS.find((x) => calma >= x.calmaMs) ?? CON_MOVIMIENTO
  return location.pathname.startsWith('/cocina') ? r.cocina : r.resto
}

function consultar(token: string, sucursal: number | null) {
  let cursor: string | undefined
  let detenido = false
  let reloj: ReturnType<typeof setTimeout> | undefined
  let peticion: AbortController | null = null
  let fallos = 0
  let ultimaRecarga = 0
  let ultimaActividad = Date.now()
  let ultimaConsulta = 0
  let otraVez = false
  const sigue = () => !detenido && sesionActual()?.token === token && sucursalPedida() === sucursal

  const ciclo = async () => {
    if (!sigue() || !visible() || !navigator.onLine) return
    peticion = new AbortController()
    ultimaConsulta = Date.now()
    otraVez = false
    const limite = setTimeout(() => peticion?.abort(), 10_000)
    let mas = false
    try {
      const r = await fetch(`${URL_API}/api/cambios${cursor === undefined ? '' : `?desde=${cursor}`}`, {
        headers: { authorization: `Bearer ${token}`, ...(sucursal && { 'x-sucursal': String(sucursal) }) },
        signal: peticion.signal,
        cache: 'no-store',
      })
      if (!sigue()) return
      if (r.status === 401) { guardarSesion(null); return }
      if (!r.ok) throw new Error('No se pudo sincronizar.')
      const lote = await r.json() as Lote
      if (!sigue()) return
      if (typeof lote.cursor !== 'string' || !/^\d+$/.test(lote.cursor) || !Array.isArray(lote.cambios)) throw new Error('Respuesta incompleta.')
      const ahora = Date.now()
      if (!conectado || lote.recargar || lote.cambios.length) ultimaActividad = ahora
      const recuperar = !conectado || lote.recargar || ahora - ultimaRecarga > REPASO_MS
      // El cursor avanza solo después de procesar el lote, sin repetir sonidos.
      lote.cambios.forEach(({ cambio }) => emitir(cambio))
      cursor = lote.cursor
      if (recuperar) { emitir(TODO); ultimaRecarga = ahora }
      estado(true)
      fallos = 0
      mas = !!lote.mas
    } catch {
      if (!sigue()) return
      estado(false)
      fallos++
    } finally {
      clearTimeout(limite)
      peticion = null
      if (sigue() && visible() && navigator.onLine) {
        const demora = fallos ? Math.min(30_000, 1500 * 2 ** Math.min(fallos, 4)) : mas || otraVez ? 50 : ritmo(Date.now() - ultimaActividad)
        reloj = setTimeout(() => void ciclo(), demora)
      }
    }
  }
  const despertar = () => {
    clearTimeout(reloj)
    if (!visible() || !navigator.onLine) {
      peticion?.abort()
      estado(false)
      return
    }
    ultimaActividad = Date.now()
    if (!peticion) void ciclo()
  }
  const preguntarYa = () => {
    if (!visible() || !navigator.onLine) return
    if (peticion) { otraVez = true; return }
    clearTimeout(reloj)
    void ciclo()
  }
  // Lo que esta pestaña acaba de guardar se ve enseguida, sin esperar el turno.
  const guardado = () => {
    ultimaActividad = Date.now()
    preguntarYa()
  }
  // Alguien toca una pantalla que estaba en calma: se pone al día en ese momento.
  const tocada = () => {
    ultimaActividad = Date.now()
    if (!fallos && ultimaActividad - ultimaConsulta > CON_MOVIMIENTO.resto) preguntarYa()
  }
  alGuardar.add(guardado)
  window.addEventListener('pointerdown', tocada, { passive: true })
  window.addEventListener('keydown', tocada)
  document.addEventListener('visibilitychange', despertar)
  window.addEventListener('online', despertar)
  window.addEventListener('offline', despertar)
  void ciclo()
  return () => {
    detenido = true
    clearTimeout(reloj)
    peticion?.abort()
    alGuardar.delete(guardado)
    window.removeEventListener('pointerdown', tocada)
    window.removeEventListener('keydown', tocada)
    document.removeEventListener('visibilitychange', despertar)
    window.removeEventListener('online', despertar)
    window.removeEventListener('offline', despertar)
  }
}

function usarConexion() {
  const sesion = useSesion()
  const vista = useVista()
  useEffect(() => {
    suscripciones++
    asegurarConexion()
    return () => {
      suscripciones--
      queueMicrotask(() => { if (!suscripciones) cerrarConexion() })
    }
  }, [sesion, vista])
}

export function useEnLinea() {
  usarConexion()
  return useSyncExternalStore((o) => { oyentesEstado.add(o); return () => oyentesEstado.delete(o) }, () => conectado)
}

export function useCambios(fn: (c: Cambio) => void) {
  const ref = useRef(fn)
  ref.current = fn
  usarConexion()
  useEffect(() => {
    const oyente = (c: Cambio) => ref.current(c)
    oyentesCambio.add(oyente)
    return () => { oyentesCambio.delete(oyente) }
  }, [])
}
