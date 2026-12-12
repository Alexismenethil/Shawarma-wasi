import { useSearchParams } from 'react-router'
import { fechaCorta, hoyLima, sumarDias } from '../../lib/formato'
import { CampoFecha } from './piezas'

const PERIODOS = [
  { clave: 'dia', nombre: 'Día' },
  { clave: 'semana', nombre: 'Semana' },
  { clave: 'mes', nombre: 'Mes' },
  { clave: 'rango', nombre: 'Rango' },
  { clave: 'anio', nombre: 'Año' },
] as const
type Periodo = (typeof PERIODOS)[number]['clave']

const fechaValida = (f: string | null): f is string => !!f && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`)) && sumarDias(f, 0) === f
const primera = (a: string, b: string) => (a < b ? a : b)
const ultima = (a: string, b: string) => (a > b ? a : b)
const finDeMes = (f: string) => {
  const mes = new Date(`${f.slice(0, 7)}-01T12:00:00Z`)
  mes.setUTCMonth(mes.getUTCMonth() + 1, 0)
  return mes.toISOString().slice(0, 10)
}

function fechas(periodo: Exclude<Periodo, 'rango'>, fecha: string, hoy: string) {
  switch (periodo) {
    case 'dia':
      return { desde: fecha, hasta: fecha }
    case 'semana': {
      const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay()
      const desde = sumarDias(fecha, -((dia + 6) % 7))
      return { desde, hasta: primera(sumarDias(desde, 6), hoy) }
    }
    case 'mes':
      return { desde: `${fecha.slice(0, 7)}-01`, hasta: primera(finDeMes(fecha), hoy) }
    case 'anio':
      return { desde: `${fecha.slice(0, 4)}-01-01`, hasta: primera(`${fecha.slice(0, 4)}-12-31`, hoy) }
  }
}

export function useRango(porDefecto: 'semana' | 'mes') {
  const [params, setParams] = useSearchParams()
  const hoy = hoyLima()
  const preset = params.get('p')
  const fecha = params.get('fecha')
  const desdeManual = params.get('desde')
  const hastaManual = params.get('hasta')
  const periodo = PERIODOS.find(({ clave }) => clave === preset)?.clave
    ?? (preset === 'hoy' ? 'dia' : preset === 'pasado' ? 'mes' : desdeManual || preset === '7' || preset === '30' ? 'rango' : porDefecto)
  const anterior = sumarDias(`${hoy.slice(0, 7)}-01`, -1)
  const referencia = fechaValida(fecha) ? primera(fecha, hoy) : preset === 'pasado' ? anterior : hoy
  const desdeRango = fechaValida(desdeManual) ? primera(desdeManual, hoy) : sumarDias(hoy, preset === '30' ? -29 : -6)
  const hastaRango = fechaValida(hastaManual) ? ultima(desdeRango, primera(hastaManual, hoy)) : hoy
  const { desde, hasta } = periodo === 'rango'
    ? { desde: desdeRango, hasta: primera(hastaRango, sumarDias(desdeRango, 400)) }
    : fechas(periodo, referencia, hoy)

  const elegir = (p: Periodo) => {
    if (p === periodo) return
    setParams((ps) => {
      ps.set('p', p)
      ps.delete('desde')
      ps.delete('hasta')
      if (p === 'rango') {
        ps.delete('fecha')
        ps.set('desde', desde)
        ps.set('hasta', hasta)
      } else {
        ps.set('fecha', periodo === 'rango' ? hasta : referencia)
      }
      return ps
    }, { replace: true })
  }
  const fijarFecha = (f: string) => {
    if (!fechaValida(f) || f > hoy) return
    setParams((ps) => {
      ps.set('p', periodo)
      ps.set('fecha', f)
      return ps
    }, { replace: true })
  }
  const fijarRango = (d: string, h: string) => {
    if (!fechaValida(d) || !fechaValida(h) || d > h || h > hoy || h > sumarDias(d, 400)) return
    setParams((ps) => {
      ps.set('p', 'rango')
      ps.set('desde', d)
      ps.set('hasta', h)
      return ps
    }, { replace: true })
  }
  return { desde, hasta, periodo, referencia, hoy, elegir, fijarFecha, fijarRango }
}

export function FiltroRango({ rango }: { rango: ReturnType<typeof useRango> }) {
  const { periodo, referencia, desde, hasta, hoy, elegir, fijarFecha, fijarRango } = rango
  const anioActual = Number(hoy.slice(0, 4))
  const anio = Number(referencia.slice(0, 4))
  const anios = Array.from({ length: anioActual - 2026 + 1 }, (_, i) => anioActual - i)
  if (anio < 2026) anios.push(anio)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Periodo del reporte" className="flex max-w-full flex-wrap border border-reja-2 bg-hoja">
        {PERIODOS.map(({ clave, nombre }) => (
          <button
            key={clave}
            type="button"
            aria-pressed={periodo === clave}
            onClick={() => elegir(clave)}
            className={`h-9 border-r border-reja px-3 text-[13.5px] last:border-r-0 ${periodo === clave ? 'bg-verde-2 font-medium text-white' : 'text-tinta-2 hover:bg-gris-100'}`}
          >
            {nombre}
          </button>
        ))}
      </div>
      {periodo === 'rango' ? (
        <>
          <CampoFecha etiqueta="Desde" valor={desde} max={hoy} alCambiar={(d) => {
            if (fechaValida(d)) fijarRango(d, ultima(d, primera(hasta, sumarDias(d, 400))))
          }} />
          <CampoFecha etiqueta="Hasta" valor={hasta} min={desde} max={primera(sumarDias(desde, 400), hoy)} alCambiar={(h) => fijarRango(desde, h)} />
        </>
      ) : periodo === 'mes' ? (
        <CampoFecha etiqueta="Mes" tipo="month" valor={referencia.slice(0, 7)} max={hoy.slice(0, 7)} alCambiar={(m) => fijarFecha(`${m}-01`)} />
      ) : periodo === 'anio' ? (
        <label className="flex h-9 items-center gap-2 border border-reja-2 bg-hoja px-2.5 text-[13.5px] focus-within:border-azul">
          Año
          <select value={anio} onChange={(e) => fijarFecha(`${e.target.value}-01-01`)} className="bg-transparent tabular-nums">
            {anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      ) : (
        <>
          <CampoFecha etiqueta={periodo === 'semana' ? 'Fecha de la semana' : 'Fecha'} valor={referencia} max={hoy} alCambiar={fijarFecha} />
          {periodo === 'semana' && <span className="text-[13.5px] text-tinta-2">{fechaCorta(desde)} – {fechaCorta(hasta)}</span>}
        </>
      )}
    </div>
  )
}
