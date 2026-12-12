import { useCallback, useEffect, useState } from 'react'
import type { MarcaAsistencia, RegistroAsistencia } from '@wasi/shared'
import { api } from '../../lib/api'
import { sesionActual } from '../../lib/sesion'

type MarcasDelDia = { fecha: string; marcas: MarcaAsistencia[] }
type Entrada = { datos?: unknown; hasta: number; pendiente?: Promise<unknown> }

let token: string | undefined
const memoria = new Map<string, Entrada>()

/** Un caché breve por sesión y pestaña, sin persistir asistencia en el dispositivo. */
export function prepararConsultasAsistencia() {
  const actual = sesionActual()?.token
  if (token === actual) return
  memoria.clear()
  token = actual
}

export const rutaMarcas = (fecha: string) => `/asistencia/marcas?fecha=${fecha}`
export const rutaTrabajadores = '/asistencia/trabajadores'

export function invalidarAsistencia(prefijo: string) {
  prepararConsultasAsistencia()
  for (const ruta of memoria.keys()) if (ruta.startsWith(prefijo)) memoria.delete(ruta)
}

export function recordarMarca({ fecha, marca }: RegistroAsistencia) {
  invalidarAsistencia(`/asistencia/auditoria?fecha=${fecha}`)
  const ruta = rutaMarcas(fecha)
  const entrada = memoria.get(ruta)
  const datos = entrada?.datos as MarcasDelDia | undefined
  if (entrada?.pendiente) memoria.delete(ruta)
  if (!entrada || !datos || entrada.pendiente || datos.marcas.some((m) => m.id === marca.id)) return
  memoria.set(ruta, { datos: { ...datos, marcas: [...datos.marcas, marca] }, hasta: entrada.hasta })
}

export function consultarAsistencia<T>(ruta: string, forzar = false): Promise<T> {
  prepararConsultasAsistencia()
  const previa = memoria.get(ruta)
  if (previa?.pendiente) return previa.pendiente as Promise<T>
  if (!forzar && previa && previa.hasta > Date.now()) return Promise.resolve(previa.datos as T)

  const entrada: Entrada = { datos: previa?.datos, hasta: 0 }
  const pendiente = api<T>(ruta).then((datos) => {
    if (memoria.get(ruta) === entrada) {
      entrada.datos = datos
      entrada.hasta = Date.now() + 30_000
    }
    return datos
  }).finally(() => {
    entrada.pendiente = undefined
  })
  entrada.pendiente = pendiente
  memoria.delete(ruta)
  memoria.set(ruta, entrada)
  if (memoria.size > 8) memoria.delete(memoria.keys().next().value!)
  return pendiente
}

export function useConsultaAsistencia<T>(ruta: string) {
  const [respuesta, setRespuesta] = useState<{ ruta: string; datos?: T; error?: string }>()
  const [version, setVersion] = useState(0)
  const recargar = useCallback(() => {
    prepararConsultasAsistencia()
    const entrada = memoria.get(ruta)
    if (entrada) entrada.hasta = 0
    setVersion((n) => n + 1)
  }, [ruta])

  useEffect(() => {
    let vigente = true
    const pedir = () => {
      void consultarAsistencia<T>(ruta)
        .then((datos) => { if (vigente) setRespuesta({ ruta, datos }) })
        .catch((e: Error) => { if (vigente) setRespuesta({ ruta, error: e.message }) })
    }
    const alVolver = () => { if (document.visibilityState === 'visible') pedir() }
    pedir()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      vigente = false
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [ruta, version])

  const actual = respuesta?.ruta === ruta ? respuesta : undefined
  return { datos: actual?.datos, error: actual?.error, cargando: !actual, recargar }
}
