import { useState } from 'react'
import { Barras, tendenciaVentas } from './graficos'
import { enSoles, Panel } from './piezas'
import type { ReporteDia, ReporteRango } from './tipos'

function horas(filas: ReporteDia['porHora']) {
  const inicio = filas[0]?.hora ?? 0
  const fin = filas.at(-1)?.hora ?? inicio
  return Array.from({ length: fin - inicio + 1 }, (_, i) => {
    const hora = inicio + i
    const fila = filas.find(f => f.hora === hora)
    const etiqueta = String(hora).padStart(2, '0') + ':00'
    return { etiqueta, detalle: etiqueta + ' – ' + etiqueta.slice(0, 2) + ':59', valor: fila?.ventas ?? 0 }
  })
}

export function Tendencia({ reporte, periodo }: {
  reporte: ReporteDia | ReporteRango
  periodo: string
}) {
  const diario = periodo === 'dia'
  const serie = 'serie' in reporte && !diario
    ? tendenciaVentas(reporte.serie, reporte.desde, reporte.hasta, periodo === 'anio')
    : { datos: horas(reporte.porHora), porMes: false }
  const unidad = diario ? 'hora' : serie.porMes ? 'mes' : 'día'
  return <GraficoVentas datos={serie.datos} unidad={unidad} ventas={reporte.totales.ventas} pedidos={reporte.totales.pedidos} />
}

export function GraficoVentas({ datos, unidad, ventas, pedidos, porCaja = false }: {
  datos: ReturnType<typeof tendenciaVentas>['datos']
  unidad: string
  ventas: number
  pedidos: number
  porCaja?: boolean
}) {
  const [linea, setLinea] = useState(false)
  const pico = datos.reduce((m, f) => f.valor > m.valor ? f : m, datos[0])
  return (
    <Panel titulo={`Tendencia de ventas por ${unidad}`} className="my-4" acciones={
      <div className="flex shrink-0 overflow-hidden rounded border border-reja-2 text-[13px]">
        {['Barras', 'Línea'].map((nombre, i) => (
          <button key={nombre} type="button" aria-pressed={linea === !!i} onClick={() => setLinea(!!i)}
            className={`px-2.5 py-1.5 ${linea === !!i ? 'bg-[#134f5c] text-white' : 'hover:bg-gris-100'}`}>{nombre}</button>
        ))}
      </div>
    }>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-tinta-2">
        <span>Ventas netas <b className="ml-1 text-lg text-tinta tabular-nums">{enSoles(ventas)}</b> · {pedidos} pedidos{porCaja && ' · Por fecha de apertura de caja'}</span>
        {pico?.valor > 0 && <span className="rounded bg-[#e5f5ef] px-2.5 py-1 text-[#105347]">Mayor venta · {pico.detalle} · <b>{enSoles(pico.valor)}</b></span>}
      </div>
      <Barras datos={datos} mostrarValores alto={225} color="#13786f" linea={linea} formato={enSoles}
        formatoEje={v => (v / 100).toLocaleString('es-PE')} />
    </Panel>
  )
}
