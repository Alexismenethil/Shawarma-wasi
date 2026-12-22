import { useCallback, useEffect, useRef, useState } from 'react'
import type { Cambio } from '@wasi/shared'
import { api } from './api'
import { CONSULTA, TODO, useCambios } from './tiempo-real'
import { useVista } from './sucursal'

/**
 * Datos del servidor que se mantienen solos al día: se piden al montar, al
 * volver a la pestaña, cada vez que el socket avisa un cambio que les toca y
 * cuando el administrador cambia de sucursal.
 */
export function useRecurso<T>(ruta: string | null, leTocaElCambio: (c: Cambio) => boolean = () => true) {
  const [datos, setDatos] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const vigente = useRef(0)
  const vista = useVista()
  const enCola = useRef(false)

  const recargar = useCallback(async () => {
    if (!ruta) return
    const turno = ++vigente.current
    try {
      const d = await api<T>(ruta)
      if (turno === vigente.current) {
        setDatos(d)
        setError(null)
      }
    } catch (e) {
      if (turno === vigente.current) setError((e as Error).message)
    } finally {
      if (turno === vigente.current) setCargando(false)
    }
    // La sucursal viaja en la cabecera, no en la ruta: al cambiarla, se vuelve a pedir.
  }, [ruta, vista])

  useEffect(() => {
    setCargando(true)
    void recargar()
    // En Vercel, al volver a la pestaña la sincronización ya avisa que se pida todo: aquí sería pedirlo dos veces.
    if (CONSULTA && leTocaElCambio(TODO)) return
    const alVolver = () => document.visibilityState === 'visible' && void recargar()
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [recargar])

  useCambios((c) => {
    if (!leTocaElCambio(c) || enCola.current) return
    // Varios avisos llegan juntos en una misma consulta: se recarga una sola vez.
    enCola.current = true
    queueMicrotask(() => {
      enCola.current = false
      void recargar()
    })
  })

  return { datos, setDatos, error, cargando, recargar }
}
