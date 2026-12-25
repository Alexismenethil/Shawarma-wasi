import { useState } from 'react'
import { Link } from 'react-router'
import { mdiDownload, mdiRefresh } from '@mdi/js'
import { HORARIOS_ASISTENCIA, TIPOS_MARCA_ASISTENCIA, TURNOS_ASISTENCIA, type MarcaAsistencia, type MarcaAuditoriaAsistencia, type TrabajadorAsistencia } from '@wasi/shared'
import { Boton, BotonIcono } from '../../componentes/boton'
import { hora } from '../../lib/formato'
import { consultarAsistencia, rutaMarcas, rutaTrabajadores, useConsultaAsistencia } from './consulta'
import { tipoNombre } from './marcacion'

type Filtro = { fecha: string; elegirFecha: (dia: string) => void }
type Consulta<T> = { fecha: string; marcas: T[] }
type BloqueAuditoria = Consulta<MarcaAuditoriaAsistencia> & { siguiente: number | null }
const rutaAuditoria = (fecha: string, despues?: number) => `/asistencia/auditoria?fecha=${fecha}${despues ? `&despues=${despues}` : ''}`
const formatoExacto = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23',
})
const medios = { DNI: 'DNI manual', QR: 'Código QR', BARRAS: 'Código de barras' }

function CampoFecha({ fecha, elegirFecha }: Filtro) {
  return (
    <label className="flex min-h-11 items-center gap-2 border border-reja-2 bg-hoja px-2.5">
      <span className="text-[13px] font-medium text-tinta-2">Fecha</span>
      <input type="date" className="min-w-0 bg-transparent text-[16px] outline-offset-2" value={fecha}
        onChange={(e) => { if (e.target.value) elegirFecha(e.target.value) }} />
    </label>
  )
}

export function RegistrosDelDia({ fecha, elegirFecha }: Filtro) {
  const { datos: trabajadores, error: errorTrabajadores, recargar: recargarPersonal } = useConsultaAsistencia<TrabajadorAsistencia[]>(rutaTrabajadores)
  const { datos, error, cargando, recargar } = useConsultaAsistencia<Consulta<MarcaAsistencia>>(rutaMarcas(fecha))
  const marcas = datos?.fecha === fecha ? datos.marcas : null
  const porPersona = new Map((marcas ?? []).map((m) => [`${m.trabajadorId}:${m.turno}:${m.tipo}`, m]))
  const conMarcas = new Map((marcas ?? []).map((m) => [m.trabajadorId, m.nombreMarcado]))
  const personas = (trabajadores ?? []).filter((p) => p.activo || conMarcas.has(p.id))

  return (
    <section className="hoja sombra-hoja overflow-hidden" aria-labelledby="registro-del-dia">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-reja px-3 py-2 sm:px-4">
        <h2 id="registro-del-dia" className="text-[15.5px] font-bold text-tinta">Registro del día</h2>
        <div className="flex gap-1.5">
          <CampoFecha fecha={fecha} elegirFecha={elegirFecha} />
          <BotonIcono icono={mdiRefresh} titulo="Actualizar registros" className="border border-reja-2" onClick={() => { void recargar(); void recargarPersonal() }} />
        </div>
      </div>
      {(error || errorTrabajadores) && <p role="alert" className="px-4 py-3 text-rojo-oscuro sm:px-6">{error || errorTrabajadores}</p>}
      {cargando && <p role="status" className="px-4 py-3 text-tinta-2 sm:px-6">Cargando registros…</p>}
      {!cargando && trabajadores && personas.length === 0 && (
        <p className="px-4 py-5 text-tinta-2 sm:px-6">Aún no hay trabajadores para mostrar. <Link to="/asistencia/trabajadores" className="font-medium text-verde-3 underline">Administrar trabajadores</Link></p>
      )}
      {marcas && personas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[12px] sm:text-[14px]">
            <thead>
              <tr className="bg-verde-2 text-white">
                <th rowSpan={2} scope="col" className="px-3 py-2.5 text-left font-semibold sm:px-6">Trabajador</th>
                {TURNOS_ASISTENCIA.map((turno) => <th key={turno} colSpan={2} scope="colgroup" className="border-l border-white/30 px-2 py-1.5 text-center font-medium">{HORARIOS_ASISTENCIA[turno].nombre}</th>)}
              </tr>
              <tr className="bg-gris-100 text-tinta">
                {TURNOS_ASISTENCIA.flatMap((turno) => TIPOS_MARCA_ASISTENCIA.map((tipo) => (
                  <th key={`${turno}:${tipo}`} scope="col" className={`px-1.5 py-2 text-center font-medium sm:w-[14%] ${tipo === 'INGRESO' ? 'border-l border-reja' : ''}`}>{tipoNombre[tipo]}</th>
                )))}
              </tr>
            </thead>
            <tbody>
              {personas.map((persona) => (
                <tr key={persona.id} className="border-t border-reja">
                  <th scope="row" className="max-w-[13rem] px-3 py-3 text-left font-semibold break-words sm:px-6">{conMarcas.get(persona.id) ?? persona.nombre}</th>
                  {TURNOS_ASISTENCIA.flatMap((turno) => TIPOS_MARCA_ASISTENCIA.map((tipo) => {
                    const marca = porPersona.get(`${persona.id}:${turno}:${tipo}`)
                    return <td key={`${turno}:${tipo}`} className={`px-1.5 py-3 text-center ${marca ? 'font-semibold text-verde-3' : 'text-tinta-3'} ${tipo === 'INGRESO' ? 'border-l border-reja' : ''}`}>{marca ? hora(marca.horaAsistencia) : '—'}</td>
                  }))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function descargarAuditoria(fecha: string, marcas: MarcaAuditoriaAsistencia[]) {
  const filas = [
    ['Fecha de turno', 'Trabajador', 'DNI', 'Turno', 'Marca', 'Hora de asistencia (Lima)', 'Hora exacta (Lima)', 'Medio', 'Registró', 'Horario', 'Sucursal QR', 'Sucursal marcada'],
    ...marcas.map((m) => [
      fecha, m.nombreMarcado, m.dniMarcado, HORARIOS_ASISTENCIA[m.turno].nombre, tipoNombre[m.tipo],
      formatoExacto.format(new Date(m.horaAsistencia)), formatoExacto.format(new Date(m.horaExacta)), medios[m.medio], m.registradaPor?.nombre ?? 'Perfil personal', m.horarioAplicado ?? '', m.sucursalQr ?? '', m.sucursalMarcada ?? '',
    ]),
  ]
  const celda = (texto: string) => {
    const seguro = /^[\s]*[=+@-]|^[\r\n\t]/.test(texto) ? `'${texto}` : texto
    return `"${seguro.replaceAll('"', '""')}"`
  }
  const csv = '\uFEFF' + filas.map((fila) => fila.map(celda).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  Object.assign(document.createElement('a'), { href: url, download: `auditoria-asistencia-${fecha}.csv` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function Auditoria({ fecha, elegirFecha }: Filtro) {
  const [cursores, setCursores] = useState<number[]>([])
  const [exportando, setExportando] = useState(false)
  const [errorCsv, setErrorCsv] = useState('')
  const { datos: consulta, error, cargando, recargar } = useConsultaAsistencia<BloqueAuditoria>(rutaAuditoria(fecha, cursores.at(-1)))
  const datos = consulta?.fecha === fecha ? consulta.marcas : null

  async function exportarDia() {
    setExportando(true)
    setErrorCsv('')
    try {
      const marcas: MarcaAuditoriaAsistencia[] = []
      let despues: number | undefined
      do {
        const bloque = await consultarAsistencia<BloqueAuditoria>(rutaAuditoria(fecha, despues))
        marcas.push(...bloque.marcas)
        despues = bloque.siguiente ?? undefined
      } while (despues !== undefined)
      descargarAuditoria(fecha, marcas)
    } catch (e) {
      setErrorCsv((e as Error).message)
    } finally {
      setExportando(false)
    }
  }

  return (
    <section className="hoja sombra-hoja overflow-hidden" aria-labelledby="auditoria-asistencia">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-reja px-3 py-2 sm:px-4">
        <h2 id="auditoria-asistencia" className="text-[15.5px] font-bold text-tinta">Bitácora de auditoría</h2>
        <div className="flex flex-wrap gap-1.5">
          <CampoFecha fecha={fecha} elegirFecha={(dia) => { setCursores([]); setErrorCsv(''); elegirFecha(dia) }} />
          <BotonIcono icono={mdiRefresh} titulo="Actualizar auditoría" className="border border-reja-2" onClick={() => void recargar()} />
          <Boton icono={mdiDownload} className="min-h-11" disabled={!datos?.length} cargando={exportando} onClick={() => void exportarDia()}>Descargar CSV</Boton>
        </div>
      </div>
      {(error || errorCsv) && <p role="alert" className="px-4 py-3 text-rojo-oscuro sm:px-6">{error ?? errorCsv}</p>}
      {cargando && <p role="status" className="px-4 py-3 text-tinta-2 sm:px-6">Cargando auditoría…</p>}
      {datos?.length === 0 && <p className="px-4 py-5 text-tinta-2 sm:px-6">No hay marcaciones para la fecha seleccionada.</p>}
      {datos && datos.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[650px] text-left text-[13px]">
            <thead className="bg-verde-2 text-white">
              <tr>{['Trabajador', 'Marcación', 'Hora de asistencia', 'Hora exacta', 'Medio', 'Registró', 'Horario', 'Sucursal QR', 'Sucursal marcada'].map((titulo) => (
                <th key={titulo} scope="col" className="px-3 py-2 font-medium first:pl-4 sm:first:pl-6">{titulo}</th>
              ))}</tr>
            </thead>
            <tbody>
              {datos.map((m) => (
                <tr key={m.id} className="border-t border-reja">
                  <th scope="row" className="px-3 py-3 pl-4 font-semibold sm:pl-6">{m.nombreMarcado}<span className="block font-normal text-tinta-2">DNI {m.dniMarcado}</span></th>
                  <td className="px-3 py-3">{tipoNombre[m.tipo]}<span className="block text-tinta-2">{HORARIOS_ASISTENCIA[m.turno].nombre}</span><small>{m.horarioAplicado}</small></td>
                  <td className="px-3 py-3 font-semibold text-verde-3">{hora(m.horaAsistencia)}</td>
                  <td className="px-3 py-3 whitespace-nowrap">{formatoExacto.format(new Date(m.horaExacta))}</td>
                  <td className="px-3 py-3">{medios[m.medio]}</td>
                  <td className="px-3 py-3">{m.registradaPor?.nombre ?? 'Perfil personal'}<span className="block">{m.sucursalMarcada}</span>
                    {m.sucursalQr !== m.sucursalMarcada && <span className="text-rojo-oscuro">QR de {m.sucursalQr}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(cursores.length > 0 || consulta?.siguiente) && (
        <div className="flex items-center justify-between gap-2 border-t border-reja px-3 py-2">
          <Boton disabled={!cursores.length || cargando} onClick={() => setCursores((lista) => lista.slice(0, -1))}>Anterior</Boton>
          <span className="text-[13px] text-tinta-2">Bloque {cursores.length + 1}</span>
          <Boton disabled={!consulta?.siguiente || cargando} onClick={() => {
            if (consulta?.siguiente) setCursores([...cursores, consulta.siguiente])
          }}>Siguiente</Boton>
        </div>
      )}
    </section>
  )
}
