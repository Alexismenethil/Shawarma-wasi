import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes } from 'react-router'
import { mdiAccountMultipleOutline, mdiArrowLeft, mdiClipboardClockOutline, mdiLogout, mdiShieldLockOutline } from '@mdi/js'
import { Icono } from '../../componentes/icono'
import { Logo } from '../../componentes/marca'
import { FormularioClave } from '../../componentes/formulario-clave'
import { useSalir } from '../../componentes/barra'
import { useSesion } from '../../lib/sesion'
import { useAjustesEstaticos } from '../../lib/ajustes'
import { diaLima, fechaLarga, hora, hoyLima, useAhora } from '../../lib/formato'
import { Marcacion } from './marcacion'
import { Auditoria, RegistrosDelDia } from './reportes'
import { Trabajadores } from './trabajadores'
import { Pagina } from '../admin/piezas'
import type { RegistroAsistencia } from '@wasi/shared'
import { prepararConsultasAsistencia, recordarMarca } from './consulta'

const secciones = [
  { ruta: '/asistencia', nombre: 'Marcaciones', icono: mdiClipboardClockOutline },
  { ruta: '/asistencia/trabajadores', nombre: 'Trabajadores', icono: mdiAccountMultipleOutline },
  { ruta: '/asistencia/auditoria', nombre: 'Auditoría', icono: mdiShieldLockOutline },
]

export function Asistencia() {
  const sesion = useSesion()
  const { nombre } = useAjustesEstaticos()
  const salir = useSalir()
  const ahora = new Date(useAhora(15_000))
  const [fecha, setFecha] = useState(hoyLima)
  const [versionRegistros, setVersionRegistros] = useState(0)
  useEffect(prepararConsultasAsistencia, [sesion?.token])
  const alRegistrar = useCallback((registro: RegistroAsistencia) => {
    recordarMarca(registro)
    setFecha(registro.fecha)
    setVersionRegistros((version) => version + 1)
  }, [])

  if (sesion?.usuario.rol !== 'ADMIN') {
    return (
      <div className="grid min-h-dvh place-items-center bg-fondo p-4">
        <main className="hoja sombra-hoja w-full max-w-[440px] p-6 sm:p-8">
          <Logo className="mb-4 size-12" />
          <h1 className="text-[22px] font-medium text-tinta">Asistencia del personal</h1>
          <p className="mt-1 mb-6 text-tinta-2">Inicia sesión con tu cuenta de administración.</p>
          <FormularioClave aviso={sesion ? 'Esta cuenta no tiene acceso a Asistencia.' : ''} />
          <Link to="/" className="mt-4 inline-flex min-h-11 items-center gap-2 font-medium text-verde-3"><Icono d={mdiArrowLeft} className="size-4" /> Volver al inicio</Link>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-fondo">
      <header className="bg-verde-3 text-white">
        <div className="mx-auto flex h-12 max-w-[1120px] items-center gap-2 px-3 sm:px-6">
          <Logo className="size-8 ring-1 ring-white/40" />
          <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{nombre}</p>
          <Link to="/admin" className="flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium text-white/90 hover:bg-white/10 sm:px-3"><Icono d={mdiArrowLeft} className="size-4" /> Administración</Link>
          <button type="button" aria-label="Cerrar sesión" onClick={() => void salir()} className="flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium text-white/90 hover:bg-white/10 sm:px-3">
            <Icono d={mdiLogout} className="size-5" /><span className="hidden sm:inline">Salir</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px]">
        <Pagina titulo="Asistencia del personal"
          detalle={<>{fechaLarga(diaLima(ahora))} · {hora(ahora)} Lima</>}>
          <nav aria-label="Secciones de asistencia" className="flex border-b border-reja-2">
            {secciones.map((s) => (
              <NavLink key={s.ruta} to={s.ruta} end className={({ isActive }) =>
                `-mb-px flex min-h-11 items-center gap-1.5 border border-t-2 px-2.5 text-[13px] sm:px-4 sm:text-[14px] ${isActive
                  ? 'border-reja-2 border-t-verde-2 border-b-hoja bg-hoja font-medium text-verde-2'
                  : 'border-transparent text-tinta-2 hover:bg-gris-100 hover:text-tinta'}`
              }>
                <Icono d={s.icono} className="hidden size-[17px] shrink-0 sm:block" /> {s.nombre}
              </NavLink>
            ))}
          </nav>
          <div className="mt-3">
            <Routes>
              <Route index element={<div className="grid gap-3 sm:gap-4">
                <Marcacion ahora={ahora} alRegistrar={alRegistrar} />
                <RegistrosDelDia key={versionRegistros} fecha={fecha} elegirFecha={setFecha} />
              </div>} />
              <Route path="trabajadores" element={<Trabajadores />} />
              <Route path="auditoria" element={<Auditoria fecha={fecha} elegirFecha={setFecha} />} />
              <Route path="*" element={<Navigate to="/asistencia" replace />} />
            </Routes>
          </div>
        </Pagina>
      </main>
    </div>
  )
}
