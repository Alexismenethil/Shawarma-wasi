import { Turnos, rutaHorario } from './horarios'
import type { Horario } from '@wasi/shared'
import { useCallback, useState } from 'react'
import { mdiDownload, mdiPencilOutline, mdiPlus, mdiQrcode } from '@mdi/js'
import { FORMATO_DNI, type TrabajadorAsistencia } from '@wasi/shared'
import { Boton } from '../../componentes/boton'
import { Dialogo } from '../../componentes/dialogo'
import { Icono } from '../../componentes/icono'
import { api } from '../../lib/api'
import { useAjustesEstaticos } from '../../lib/ajustes'
import { invalidarAsistencia, rutaTrabajadores, useConsultaAsistencia } from './consulta'

const campo = 'mt-1 min-h-11 w-full border border-reja-2 bg-hoja px-3 text-[16px] outline-none focus:border-verde-2 focus:ring-1 focus:ring-verde-2'
const nuevo = { id: 0, nombre: '', dni: '', activo: true }

export function Trabajadores() {
  const { nombre: negocio } = useAjustesEstaticos()
  const { datos, error, cargando, recargar } = useConsultaAsistencia<TrabajadorAsistencia[]>(rutaTrabajadores)
  const [edicion, setEdicion] = useState<TrabajadorAsistencia | null>(null)
  const [qr, setQr] = useState<{ persona: TrabajadorAsistencia; imagen: string } | null>(null)
  const [errorQr, setErrorQr] = useState('')
  const [generando, setGenerando] = useState<number | null>(null)
  const cerrar = useCallback(() => setEdicion(null), [])
  const cerrarQr = useCallback(() => setQr(null), [])

  async function mostrarQr(persona: TrabajadorAsistencia) {
    setGenerando(persona.id)
    setErrorQr('')
    try {
      const { credencialQr } = await import('./lector')
      setQr({ persona, imagen: credencialQr(persona.dni, persona.nombre, negocio) })
    } catch {
      setErrorQr('No se pudo generar el QR. Intenta nuevamente.')
    } finally {
      setGenerando(null)
    }
  }

  return (
    <section className="hoja sombra-hoja overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-reja px-3 py-2 sm:px-4">
        <h2 className="text-[15.5px] font-bold text-tinta">Trabajadores</h2>
        <Boton variante="oscuro" icono={mdiPlus} className="min-h-11" onClick={() => setEdicion(nuevo)}>Agregar trabajador</Boton>
      </div>
      {(error || errorQr) && <p role="alert" className="px-4 py-3 text-rojo-oscuro sm:px-6">{error || errorQr}</p>}
      {cargando && <p role="status" className="px-4 py-6 text-tinta-2 sm:px-6">Cargando trabajadores…</p>}
      {datos?.length === 0 && <p className="px-4 py-6 text-tinta-2 sm:px-6">Agrega al primer trabajador con su nombre y DNI.</p>}
      <ul className="divide-y divide-reja">
        {datos?.map((persona) => (
          <li key={persona.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="break-words font-semibold">{persona.nombre}</p>
              <p className="mt-0.5 text-[13px] text-tinta-2">DNI {persona.dni}{!persona.activo && ' · Inactivo'}</p>
              <p className="mt-1 text-xs font-medium text-verde-3">{persona.horario ? 'Horario individual' : 'Horario general'} · {persona.tienePin ? 'PIN activo' : 'Sin PIN personal'}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Boton icono={mdiQrcode} className="min-h-11" aria-label={`Ver QR de ${persona.nombre}`}
                disabled={generando !== null || !persona.activo} cargando={generando === persona.id} onClick={() => void mostrarQr(persona)}>Credencial</Boton>
              <Boton icono={mdiPencilOutline} className="min-h-11" aria-label={`Editar a ${persona.nombre}`} onClick={() => setEdicion(persona)}>Editar</Boton>
            </div>
          </li>
        ))}
      </ul>
      {edicion && <EditarTrabajador key={edicion.id} persona={edicion} alCerrar={cerrar} alGuardar={() => { cerrar(); invalidarAsistencia(rutaTrabajadores); recargar() }} />}
      <Dialogo abierto={!!qr} titulo="Credencial del trabajador" alCerrar={cerrarQr} ancho="max-w-[420px]"
        botones={qr && <a href={qr.imagen} download={`credencial-asistencia-${qr.persona.dni}.png`} className="boton boton-oscuro min-h-12 flex-1">
          <Icono d={mdiDownload} className="size-5" /> Descargar credencial
        </a>}>
        {qr && (
          <img src={qr.imagen} width="640" height="746" className="mx-auto w-full max-w-[320px] border border-reja"
            alt={`Credencial con código QR de ${qr.persona.nombre}, DNI ${qr.persona.dni}`} />
        )}
      </Dialogo>
    </section>
  )
}

function EditarTrabajador({ persona, alCerrar, alGuardar }: { persona: TrabajadorAsistencia; alCerrar: () => void; alGuardar: () => void }) {
  const [nombre, setNombre] = useState(persona.nombre)
  const [dni, setDni] = useState(persona.dni)
  const { datos: general } = useConsultaAsistencia<Horario>(rutaHorario)
  const [horario, cambiar] = useState(persona.horario ?? null)
  const [pin, setPin] = useState('')
  const [quitar, setQuitar] = useState(false)
  const [activo, setActivo] = useState(persona.activo)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  async function guardar() {
    if (!nombre.trim() || !FORMATO_DNI.test(dni) || guardando) return
    setError('')
    setGuardando(true)
    try {
      const opciones = { horario, pin: quitar ? null : pin || undefined }
      if (persona.id) await api(`/asistencia/trabajadores/${persona.id}`, { metodo: 'PATCH', cuerpo: { nombre: nombre.trim(), dni, activo, ...opciones } })
      else await api('/asistencia/trabajadores', { cuerpo: { nombre: nombre.trim(), dni, ...opciones } })
      alGuardar()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialogo abierto titulo={persona.id ? 'Editar trabajador' : 'Agregar trabajador'} alCerrar={alCerrar}
      botones={<Boton type="submit" form="editar-trabajador-asistencia" variante="guardar" cargando={guardando}
        disabled={!nombre.trim() || !FORMATO_DNI.test(dni)}>Guardar trabajador</Boton>}>
      <form id="editar-trabajador-asistencia" className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void guardar() }}>
        <label className="font-medium">Nombre completo
          <input className={campo} maxLength={100} autoComplete="off" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        </label>
        <label className="font-medium">DNI
          <input className={campo} inputMode="numeric" autoComplete="off" maxLength={8} pattern="[0-9]{8}" value={dni}
            onChange={(e) => setDni(e.target.value.replace(/\D/g, ''))} required />
        </label>
        <label className="font-medium">PIN personal para marcar con el celular
          <input className={campo} type="password" autoComplete="new-password" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" value={pin}
            disabled={quitar} placeholder={persona.tienePin ? 'Dejar vacío para conservar' : '6 dígitos · Opcional'} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} />
        </label>
        {persona.tienePin && <label><input type="checkbox" checked={quitar} onChange={e => setQuitar(e.target.checked)} /> Quitar PIN y cerrar sesión personal</label>}
        {persona.tienePin && dni !== persona.dni && <p>Al cambiar el DNI, asigna un PIN nuevo o se desactivará el acceso personal.</p>}
        <label className="flex min-h-11 items-center gap-2 font-semibold">
          <input className="size-5" type="checkbox" checked={!!horario} disabled={!general && !horario}
            onChange={e => cambiar(e.target.checked ? general! : null)} /> Usar horario individual
        </label>
        {horario ? <Turnos valor={horario} cambiar={cambiar} /> : <p className="text-sm text-tinta-2">Sigue el horario general y sus cambios.</p>}
        {!!persona.id && <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={activo} onChange={(e) => setActivo(e.target.checked)} /> Trabajador activo</label>}
        {error && <p role="alert" className="text-rojo-oscuro">{error}</p>}
      </form>
    </Dialogo>
  )
}
