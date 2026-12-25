import { Horarios } from './horarios'
import { mdiTuneVariant } from '@mdi/js'
import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import { mdiAccountMultipleOutline, mdiArrowLeft, mdiClipboardClockOutline, mdiKeyVariant, mdiLogout, mdiShieldLockOutline } from '@mdi/js'
import { Icono } from '../../componentes/icono'
import { Logo } from '../../componentes/marca'
import { FormularioClave } from '../../componentes/formulario-clave'
import { Boton } from '../../componentes/boton'
import { confirmar } from '../../componentes/dialogo'
import { avisar } from '../../componentes/avisos'
import { api } from '../../lib/api'
import { guardarSesion, useSesion } from '../../lib/sesion'
import { useAjustesEstaticos } from '../../lib/ajustes'
import { diaLima, fechaLarga, hora, hoyLima, useAhora } from '../../lib/formato'
import { Marcacion } from './marcacion'
import { Auditoria, RegistrosDelDia } from './reportes'
import { Trabajadores } from './trabajadores'
import { Pagina } from '../admin/piezas'
import type { RegistroAsistencia } from '@wasi/shared'
import { prepararConsultasAsistencia, recordarMarca } from './consulta'
import { AjustarPin, EntradaPin, rutaAccesoPin, sinPin, type AccesoPin } from './pin'

const secciones = [
  { ruta: '/asistencia', nombre: 'Marcaciones', icono: mdiClipboardClockOutline },
  { ruta: '/asistencia/trabajadores', nombre: 'Trabajadores', icono: mdiAccountMultipleOutline },
  { ruta: '/asistencia/configuracion', nombre: 'Horarios y QR', icono: mdiTuneVariant },
  { ruta: '/asistencia/auditoria', nombre: 'Auditoría', icono: mdiShieldLockOutline },
]

export function Asistencia() {
  const sesion = useSesion()
  const { nombre } = useAjustesEstaticos()
  const { pathname } = useLocation()
  const esAdmin = sesion?.usuario.rol === 'ADMIN'
  const esMarcacion = pathname === '/asistencia' || pathname === '/asistencia/'
  const [acceso, setAcceso] = useState<AccesoPin | null>(null)
  const [conClave, setConClave] = useState(false)
  const [editarPin, setEditarPin] = useState(false)
  const cerrarPin = useCallback(() => setEditarPin(false), [])
  const alVencerPin = useCallback(() => setAcceso((estado) => estado && { ...estado, activa: false }), [])
  useEffect(() => {
    const control = new AbortController()
    void api<AccesoPin>(rutaAccesoPin, { accesoAsistencia: 'dispositivo', señal: control.signal })
      .then(setAcceso)
      .catch(() => { if (!control.signal.aborted) setAcceso(sinPin) })
    return () => control.abort()
  }, [sesion?.token])

  async function salir() {
    if (!await confirmar({ titulo: 'Cerrar sesión', mensaje: '¿Cerrar la sesión en este dispositivo?', aceptar: 'Cerrar sesión', variante: 'oscuro' })) return
    try {
      if (acceso?.activa) await api(`${rutaAccesoPin}/salir`, { cuerpo: {}, accesoAsistencia: 'dispositivo' })
      alVencerPin()
      setConClave(false)
      if (esAdmin) guardarSesion(null)
    } catch (e) {
      avisar((e as Error).message, 'error')
    }
  }
  const ahora = new Date(useAhora(15_000))
  const [fecha, setFecha] = useState(hoyLima)
  const [versionRegistros, setVersionRegistros] = useState(0)
  useEffect(prepararConsultasAsistencia, [sesion?.token])
  const alRegistrar = useCallback((registro: RegistroAsistencia) => {
    recordarMarca(registro)
    setFecha(registro.fecha)
    setVersionRegistros((version) => version + 1)
  }, [])

  if (!esAdmin && !(esMarcacion && acceso?.activa)) {
    const puedePin = esMarcacion && acceso?.habilitado && !acceso.bloqueado
    return (
      <div className="grid min-h-dvh place-items-center bg-fondo p-4">
        <main className="hoja sombra-hoja w-full max-w-[440px] p-6 sm:p-8">
          <Logo className="mb-4 size-12" />
          <h1 className="text-[22px] font-medium text-tinta">Asistencia del personal</h1>
          {puedePin && !conClave ? (
            <>
              <p className="mt-1 mb-6 text-tinta-2">Ingresa el PIN configurado en este dispositivo.</p>
              <EntradaPin alEntrar={setAcceso} alBloquear={() => setAcceso({ habilitado: true, activa: false, bloqueado: true })} />
              <Boton variante="plano" className="mt-2 px-0" onClick={() => setConClave(true)}>Usar contraseña</Boton>
            </>
          ) : (
            <>
              <p className="mt-1 mb-6 text-tinta-2">{esMarcacion && acceso?.bloqueado
                ? 'PIN bloqueado. Ingresa con tu contraseña para configurarlo de nuevo.'
                : 'Inicia sesión con tu cuenta de administración.'}</p>
              <FormularioClave aviso={sesion ? 'Esta cuenta no tiene acceso administrativo a Asistencia.' : ''} />
              {puedePin && <Boton variante="plano" className="mt-2 px-0" onClick={() => setConClave(false)}>Usar PIN</Boton>}
            </>
          )}
          <Link to={esMarcacion ? '/' : '/asistencia'} className="mt-4 flex min-h-11 items-center gap-2 font-medium text-verde-3">
            <Icono d={mdiArrowLeft} className="size-4" /> {esMarcacion ? 'Volver al inicio' : 'Ir a marcaciones'}
          </Link>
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
          {esAdmin && <Link to="/admin" className="flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium text-white/90 hover:bg-white/10 sm:px-3"><Icono d={mdiArrowLeft} className="size-4" /> Administración</Link>}
          <button type="button" aria-label="Cerrar sesión" onClick={() => void salir()} className="flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium text-white/90 hover:bg-white/10 sm:px-3">
            <Icono d={mdiLogout} className="size-5" /><span className="hidden sm:inline">Salir</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px]">
        <Pagina titulo="Asistencia del personal"
          detalle={<>{fechaLarga(diaLima(ahora))} · {hora(ahora)} Lima</>}
          acciones={esAdmin && <Boton icono={mdiKeyVariant} onClick={() => setEditarPin(true)}>PIN de este dispositivo</Boton>}>
          {editarPin && esAdmin && <AjustarPin acceso={acceso ?? sinPin} alCerrar={cerrarPin} alGuardar={(estado) => {
            setAcceso(estado)
            cerrarPin()
            avisar(estado.habilitado ? 'PIN habilitado en este dispositivo.' : 'PIN desactivado en este dispositivo.', 'ok')
          }} />}
          {esAdmin && <nav aria-label="Secciones de asistencia" className="grid grid-cols-2 border-b border-reja-2 sm:flex">
            {secciones.map((s) => (
              <NavLink key={s.ruta} to={s.ruta} end className={({ isActive }) =>
                `-mb-px flex min-h-11 items-center gap-1.5 border border-t-2 px-2.5 text-[13px] sm:px-4 sm:text-[14px] ${isActive
                  ? 'border-reja-2 border-t-verde-2 border-b-hoja bg-hoja font-medium text-verde-2'
                  : 'border-transparent text-tinta-2 hover:bg-gris-100 hover:text-tinta'}`
              }>
                <Icono d={s.icono} className="hidden size-[17px] shrink-0 sm:block" /> {s.nombre}
              </NavLink>
            ))}
          </nav>}
          <div className="mt-3">
            <Routes>
              <Route index element={<div className="grid gap-3 sm:gap-4">
                <Marcacion key={esAdmin ? 'admin' : 'pin'} ahora={ahora} alRegistrar={alRegistrar} alVencerPin={esAdmin ? undefined : alVencerPin} />
                {esAdmin && <RegistrosDelDia key={versionRegistros} fecha={fecha} elegirFecha={setFecha} />}
              </div>} />
              <Route path="configuracion" element={<Horarios />} />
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
