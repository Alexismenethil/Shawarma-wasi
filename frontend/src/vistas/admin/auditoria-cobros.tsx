import { mdiDownload } from '@mdi/js'
import { useRecurso } from '../../lib/recurso'
import { diaLima, hora, soles } from '../../lib/formato'
import { Boton } from '../../componentes/boton'
import { descargarCsv, enSoles, Pagina, Panel } from './piezas'
import { FiltroRango, useRango } from './rango'

interface Anulacion {
  id: number
  numero: number
  sucursal: string
  mesa: string
  total: number
  anuladoEn: string
  cobradoEn: string
  anuladoPorId: number
  anuladoPorNombre: string
  nombreCobrador: string | null
  cobradoPorId: number | null
  motivoAnulacion: string
  pagos: { cajaId: number; metodo: string; monto: number }[]
}

const momento = (iso: string) => diaLima(iso).split('-').reverse().join('/') + ' ' + hora(iso)
const pagos = (a: Anulacion) => a.pagos.map(p => p.metodo + ' ' + enSoles(p.monto)).join(' + ')
const celda = (texto: string) => /^[\s]*[=+@-]/.test(texto) ? "'" + texto : texto

export function AuditoriaCobros() {
  const rango = useRango('mes')
  const { desde, hasta } = rango
  const { datos, cargando, error } = useRecurso<Anulacion[]>(`/reportes/auditoria-cobros?desde=${desde}&hasta=${hasta}`, c => !!c.caja)
  const filas = cargando || error ? [] : datos ?? []
  const total = filas.reduce((s, a) => s + a.total, 0)
  const descargar = () => descargarCsv(`anulaciones-${desde}-a-${hasta}.csv`, [
    ['Anulación (Lima)', 'Sucursal', 'Caja', 'Pedido', 'Nota', 'Mesa', 'Cobro (Lima)', 'Cobró', 'ID cobrador', 'Medios', 'Anulado S/', 'Administrador', 'ID administrador', 'Motivo'],
    ...filas.map(a => [momento(a.anuladoEn), celda(a.sucursal), a.pagos[0]?.cajaId, a.id, a.numero, a.mesa, momento(a.cobradoEn),
      celda(a.nombreCobrador ?? ''), a.cobradoPorId, pagos(a), soles(a.total), celda(a.anuladoPorNombre), a.anuladoPorId, celda(a.motivoAnulacion)]),
  ])
  return (
    <Pagina titulo="Auditoría de cobros" detalle="Pedidos cobrados y luego anulados · Fecha de anulación en hora de Lima"
      acciones={<>
        <FiltroRango rango={rango} />
        <Boton icono={mdiDownload} disabled={!filas.length} onClick={descargar}>Descargar CSV</Boton>
      </>}>
      <Panel titulo="Anulaciones del periodo" relleno={false}>
        {error ? <p role="alert" className="p-5">{error}</p> : cargando ? <p className="p-5">Cargando…</p> : <>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#134f5c] px-5 py-4 text-white">
            <span>{filas.length === 1 ? '1 pedido anulado' : filas.length + ' pedidos anulados'}</span>
            <span>Importe anulado <b className="ml-2 text-xl tabular-nums">{enSoles(total)}</b></span>
          </div>
          {!filas.length && <p className="p-8 text-center text-tinta-2">Sin anulaciones para las fechas y sucursales seleccionadas.</p>}
          {filas.map(a => (
            <article key={a.id} className="border-b border-reja p-5 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <b>{a.sucursal} · Caja N° {a.pagos[0]?.cajaId} · Nota N° {a.numero} · {a.mesa}</b>
                <b className="text-base text-[#a61c00] tabular-nums">{enSoles(a.total)}</b>
              </div>
              <div className="mt-2 grid gap-2 text-tinta-2 md:grid-cols-3">
                <div>Cobró · {momento(a.cobradoEn)}<br/><strong className="text-tinta">{a.nombreCobrador ?? 'Sin identificar'}</strong></div>
                <div>Anuló · {momento(a.anuladoEn)}<br/><strong className="text-tinta">{a.anuladoPorNombre} (ID {a.anuladoPorId})</strong></div>
                <div>Pedido #{a.id}<br/><strong className="text-tinta">{pagos(a)}</strong></div>
              </div>
              <p className="mt-3 border-l-4 border-[#d8a448] bg-crema px-3 py-2 wrap-anywhere"><b>Motivo</b> · {a.motivoAnulacion}</p>
            </article>
          ))}
        </>}
      </Panel>
    </Pagina>
  )
}
