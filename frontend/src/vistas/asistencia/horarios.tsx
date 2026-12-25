import { useState } from 'react'
import { mdiWeatherSunsetUp, mdiWeatherSunsetDown, mdiCheck, mdiQrcode } from '@mdi/js'
import { HORARIOS_ASISTENCIA, TURNOS_ASISTENCIA, type Horario } from '@wasi/shared'
import { Boton } from '../../componentes/boton'
import { Icono } from '../../componentes/icono'
import { confirmar } from '../../componentes/dialogo'
import { avisar } from '../../componentes/avisos'
import { api } from '../../lib/api'
import { useAjustesEstaticos } from '../../lib/ajustes'
import { invalidarAsistencia, useConsultaAsistencia } from './consulta'

export const rutaHorario = '/asistencia/horario'
export function Turnos({ valor, cambiar }: { valor: Horario; cambiar: (h: Horario) => void }) {
  return <div className="grid gap-3">
    {TURNOS_ASISTENCIA.map(t => {
      const tramo = valor[t]
      const nombre = HORARIOS_ASISTENCIA[t].nombre
      const actualizar = (datos: Partial<typeof tramo>) => cambiar({ ...valor, [t]: { ...tramo, ...datos } })
      return <fieldset key={t} className="rounded-xl border border-reja bg-gris-50 p-3">
        <label className="flex min-h-9 cursor-pointer items-center gap-2 font-semibold">
          <Icono d={t === 'MANANA' ? mdiWeatherSunsetUp : mdiWeatherSunsetDown} className="size-6 text-verde-3" />
          {nombre}
          <span className="ml-auto text-xs font-medium text-tinta-2">{tramo.activo ? 'Activo' : 'Desactivado'}</span>
          <input type="checkbox" aria-label={'Turno ' + nombre} checked={tramo.activo} onChange={e => actualizar({ activo: e.target.checked })}
            className="h-6 w-11 cursor-pointer appearance-none rounded-full bg-gray-400 p-1 before:block before:size-4 before:rounded-full before:bg-white checked:bg-verde-2 checked:before:translate-x-5" />
        </label>
        {tramo.activo && <div className="mt-2 grid grid-cols-2 gap-3">{(['ingreso','salida'] as const).map(k =>
          <label key={k} className="text-sm text-tinta-2">{k === 'ingreso' ? 'Ingreso' : 'Salida'}
            <input required type="time" aria-label={k + ' ' + nombre} value={tramo[k]} onChange={e => actualizar({ [k]: e.target.value })}
              className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-reja-2 bg-white px-2 text-base font-semibold text-tinta" />
          </label>)}</div>}
      </fieldset>
    })}
    {!valor.MANANA.activo && !valor.TARDE.activo && <p className="text-rojo-oscuro">Con ambos turnos apagados se bloquean las marcaciones.</p>}
  </div>
}

function General({ inicial }: { inicial: Horario }) {
  const [h, cambiar] = useState(inicial)
  const [ocupado, guardar] = useState(false)
  return <form className="hoja sombra-hoja grid content-start gap-4 p-5" onSubmit={async e => {
    e.preventDefault()
    guardar(true)
    try {
      await api(rutaHorario, { metodo: 'PUT', cuerpo: h })
      invalidarAsistencia(rutaHorario)
      avisar('Horario general guardado.', 'ok')
    } catch (e) { avisar((e as Error).message, 'error') } finally { guardar(false) }
  }}>
    <div><h2 className="text-lg font-bold">Horario general</h2>
      <p className="text-sm text-tinta-2">Para todas las sucursales, excepto quienes tienen horario individual. Hora de Lima.</p></div>
    <Turnos valor={h} cambiar={cambiar} />
    <Boton type="submit" icono={mdiCheck} variante="oscuro" cargando={ocupado} className="min-h-12">Guardar horario</Boton>
  </form>
}

function Vincular({ id, nombre }: { id: number; nombre: string }) {
  const [url, cambiar] = useState('')
  const [ocupado, esperar] = useState(false)
  const ruta = '/asistencia/visores/' + id
  async function generar() {
    esperar(true)
    try {
      const { clave } = await api<{clave: string}>(ruta, { cuerpo: {} })
      cambiar(location.origin + '/visor/' + id + '#' + clave)
    } catch (e) { avisar((e as Error).message, 'error') } finally { esperar(false) }
  }
  return <div className="rounded-xl border border-reja p-4">
    <h3 className="mb-3 font-semibold">{nombre}</h3>
    <div className="flex flex-wrap gap-2">
      <Boton variante="oscuro" icono={mdiQrcode} cargando={ocupado} onClick={generar}>{url ? 'Renovar enlace' : 'Mostrar QR'}</Boton>
      <Boton variante="plano" onClick={async () => {
        if (!await confirmar({ titulo: 'Desvincular visor', mensaje: 'El QR de ' + nombre + ' dejará de funcionar.', aceptar: 'Desvincular' })) return
        try {
          await api(ruta, { metodo: 'DELETE' })
          cambiar('')
          avisar('Visor desvinculado.', 'ok')
        } catch (e) { avisar((e as Error).message, 'error') }
      }}>Desvincular</Boton>
    </div>
    {url && <div className="mt-3 grid gap-3 rounded-lg bg-menta-suave p-3 text-sm text-verde-3">
      <p>Enlace de un solo uso, válido 5 minutos. Al abrirlo reemplaza el visor anterior.</p>
      <div className="flex flex-wrap gap-2">
        <a className="boton boton-oscuro" href={url} target="_blank" rel="noopener noreferrer">Abrir visor ↗</a>
        <Boton onClick={async () => {
          try { await navigator.clipboard.writeText(url); avisar('Enlace copiado.', 'ok') }
          catch { window.prompt('Copia el enlace para la tablet', url) }
        }}>Copiar para la tablet</Boton>
      </div>
    </div>}
  </div>
}

export function Horarios() {
  const { datos, error } = useConsultaAsistencia<Horario>(rutaHorario)
  const { sucursales } = useAjustesEstaticos()
  return <div className="grid gap-4 md:grid-cols-2">
    {datos ? <General inicial={datos} /> : <p>{error || 'Cargando horario…'}</p>}
    <section id="visores" className="hoja sombra-hoja grid content-start gap-4 p-5">
      <div><h2 className="text-lg font-bold">Visor QR por sucursal</h2>
        <p className="mt-1 text-sm text-tinta-2">Vincula una pantalla por local. En una tablet compartida abre solo el enlace del visor y guárdalo como favorito después de activarlo.</p></div>
      {sucursales.map(s => <Vincular key={s.id} {...s} />)}
      <p className="text-sm text-tinta-2">Cada trabajador escanea con la cámara del celular. Configura su PIN personal en Trabajadores → Editar.</p>
    </section>
  </div>
}
