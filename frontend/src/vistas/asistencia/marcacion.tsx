import { useCallback, useEffect, useRef, useState } from 'react'
import { mdiArrowRight, mdiCheckCircleOutline, mdiImageOutline, mdiQrcodeScan, mdiTuneVariant } from '@mdi/js'
import { FORMATO_DNI, HORARIOS_ASISTENCIA, horarioInicial, type Horario, TIPOS_MARCA_ASISTENCIA, TURNOS_ASISTENCIA, type MedioAsistencia, type RegistroAsistencia, type TipoMarcaAsistencia, type TurnoAsistencia } from '@wasi/shared'
import { Boton } from '../../componentes/boton'
import { Icono } from '../../componentes/icono'
import { api, ErrorApi } from '../../lib/api'
import { despertarAudio, sonarOk, vibrar } from '../../lib/sonido'
import { fechaCorta, hora, hoyLima } from '../../lib/formato'
import { Panel } from '../admin/piezas'

export const tipoNombre = { INGRESO: 'Ingreso', SALIDA: 'Salida' }
type OpcionMarca = { turno: TurnoAsistencia; tipo: TipoMarcaAsistencia; horario: string }

const opcionesDe = (h: Horario): OpcionMarca[] => TURNOS_ASISTENCIA.filter(t => h[t].activo).flatMap((turno) => TIPOS_MARCA_ASISTENCIA.map((tipo) => ({
  turno, tipo, horario: h[turno][tipo === 'INGRESO' ? 'ingreso' : 'salida'],
})))

function minutos(texto: string) {
  const [h, m] = texto.split(':').map(Number)
  return h * 60 + m
}

function sugerirMarca(ahora: Date, opciones: OpcionMarca[]) {
  const minuto = minutos(hora(ahora))
  // Usa también el cierre de ayer y el ingreso de mañana alrededor de medianoche.
  const distancia = (opcion: OpcionMarca) => (minutos(opcion.horario) - minuto + 2160) % 1440 - 720
  return opciones.reduce((mejor, opcion) => {
    const actual = distancia(opcion)
    const anterior = distancia(mejor)
    return Math.abs(actual) < Math.abs(anterior) || (actual === -anterior && actual > 0) ? opcion : mejor
  })
}

export function Marcacion({
  ahora, alRegistrar, alVencerPin,
}: { ahora: Date; alRegistrar: (registro: RegistroAsistencia) => void; alVencerPin?: () => void }) {
  const [manual, setManual] = useState<OpcionMarca | null>(null)
  const [cambiar, setCambiar] = useState(false)
  const [dni, setDni] = useState('')
  const [camara, setCamara] = useState<null | typeof import('./lector')>(null)
  const [abriendoCamara, setAbriendoCamara] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const [ocupado, setOcupado] = useState(false)
  const enCurso = useRef(false)
  const [error, setError] = useState('')
  const [resultado, setResultado] = useState<RegistroAsistencia | null>(null)
  const [general, cambiarGeneral] = useState(horarioInicial)
  const [persona, identificar] = useState<{ nombre: string; horario: Horario; dni: string }>()
  const accesoAsistencia = alVencerPin ? 'dispositivo' : undefined
  useEffect(() => {
    const control = new AbortController()
    api<Horario>('/asistencia/horario', { accesoAsistencia, señal: control.signal })
      .then(cambiarGeneral).catch(e => { if (!control.signal.aborted) setError(e.message) })
    return () => control.abort()
  }, [accesoAsistencia])
  const buscar = useCallback((codigo: string) => api<{ nombre: string; horario: Horario }>('/asistencia/consulta-dni',
    { cuerpo: { dni: codigo }, accesoAsistencia }), [accesoAsistencia])
  useEffect(() => {
    if (!FORMATO_DNI.test(dni) || ocupado) return
    let vigente = true
    const reloj = setTimeout(() => {
      buscar(dni).then(p => { if (vigente) identificar({ ...p, dni }) })
        .catch(e => {
          if (!vigente) return
          if (e instanceof ErrorApi && e.estado === 401 && alVencerPin) alVencerPin()
          else setError(e.message)
        })
    }, 200)
    return () => { vigente = false; clearTimeout(reloj) }
  }, [dni, ocupado, buscar, alVencerPin])
  const actual = persona?.dni === dni ? persona : undefined
  const horario = actual?.horario ?? general
  const opciones = opcionesDe(horario)
  const seleccion = opciones.find(o => o.tipo === manual?.tipo && o.turno === manual.turno)
    ?? sugerirMarca(ahora, opciones.length ? opciones : opcionesDe(horarioInicial))

  const registrar = useCallback(async (codigo: string, medio: MedioAsistencia) => {
    if (enCurso.current || !FORMATO_DNI.test(codigo) || (medio === 'DNI' && !actual)) return

    enCurso.current = true
    setOcupado(true)
    setError('')
    setResultado(null)
    try {
      const persona = actual?.dni === codigo ? actual : await buscar(codigo)
      const activas = opcionesDe(persona.horario)
      if (!activas.length) throw new Error('Este trabajador no tiene turnos activos.')
      const { turno, tipo } = activas.find(o => o.tipo === manual?.tipo && o.turno === manual.turno) ?? sugerirMarca(new Date(), activas)
      const registro = await api<RegistroAsistencia>('/asistencia/marcas', { cuerpo: { dni: codigo, turno, tipo, medio }, accesoAsistencia: alVencerPin ? 'dispositivo' : undefined })
      setResultado(registro)
      identificar(undefined)
      setDni('')
      alRegistrar(registro)
      if (!registro.repetida) {
        sonarOk()
        vibrar(40)
      }
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 401 && alVencerPin) alVencerPin()
      else setError((e as Error).message)
    } finally {
      enCurso.current = false
      setOcupado(false)
    }
  }, [alRegistrar, alVencerPin, manual, actual, buscar])

  const alLeer = useCallback((codigo: string, medio: MedioAsistencia) => {
    setCamara(null)
    setDni(codigo)
    void registrar(codigo, medio)
  }, [registrar])

  async function abrirCamara() {
    if (camara) return setCamara(null)
    despertarAudio()
    entrada.current?.blur()
    setError('')
    setResultado(null)
    setAbriendoCamara(true)
    try {
      setCamara(await import('./lector'))
    } catch {
      setError('No se pudo abrir el lector. Intenta nuevamente o escribe el DNI.')
    } finally {
      setAbriendoCamara(false)
    }
  }

  async function abrirImagen(imagen: File) {
    setCamara(null)
    setError('')
    setResultado(null)
    setOcupado(true)
    try {
      const { leerImagen } = await import('./lector')
      const { dni, medio } = await leerImagen(imagen)
      setDni(dni)
      await registrar(dni, medio)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  function elegirMarca(opcion: OpcionMarca | null) {
    setCamara(null)
    setManual(opcion)
    setCambiar(false)
    setResultado(null)
    setError('')
  }

  const turno = { ...horario[seleccion.turno], nombre: HORARIOS_ASISTENCIA[seleccion.turno].nombre }

  return (
    <Panel titulo="Registrar asistencia" relleno={false}>
      <div className="border-b border-reja bg-gris-50">
        <div className="flex items-center gap-3 px-3 py-2 sm:px-4">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium text-tinta">{opciones.length ? tipoNombre[seleccion.tipo] + ' · ' + turno.nombre : 'Sin turnos activos'}</p>
            <p className="text-[12px] text-tinta-2">{!opciones.length ? 'Revisa el horario del trabajador' : seleccion.tipo === manual?.tipo && seleccion.turno === manual.turno ? 'Selección manual' : 'Sugerido por la hora'}</p>
          </div>
          <span className="hidden text-[13px] whitespace-nowrap text-tinta-2 sm:inline">{opciones.length > 0 && turno.ingreso + ' – ' + turno.salida}</span>
          <Boton aria-expanded={cambiar} aria-controls={cambiar ? 'opciones-marcacion' : undefined}
            disabled={ocupado || abriendoCamara} icono={mdiTuneVariant}
            onClick={() => { if (!cambiar) setCamara(null); setCambiar(!cambiar) }}>
            {cambiar ? 'Listo' : 'Cambiar'}
          </Boton>
        </div>
        {cambiar && (
          <div id="opciones-marcacion" className="grid gap-2 px-3 pb-3 sm:px-4">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {opciones.map((opcion) => (
                <button key={opcion.turno + opcion.tipo} type="button" aria-pressed={seleccion === opcion}
                  onClick={() => elegirMarca(opcion)}
                  className="min-h-12 border border-reja-2 bg-hoja px-2.5 py-1.5 text-left text-[13px] font-medium text-tinta hover:bg-gris-100 aria-pressed:border-verde-2 aria-pressed:bg-menta-suave aria-pressed:text-verde-3">
                  {tipoNombre[opcion.tipo]} · {HORARIOS_ASISTENCIA[opcion.turno].nombre}
                  <span className="block text-[12px] font-normal text-tinta-2">{opcion.horario}</span>
                </button>
              ))}
            </div>
            {manual && <Boton className="justify-self-start" onClick={() => elegirMarca(null)}>Volver a automático</Boton>}
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-2">
        <form className="grid content-start gap-2 p-3 sm:p-4"
          onSubmit={(e) => { e.preventDefault(); despertarAudio(); setCamara(null); void registrar(dni, 'DNI') }}>
          <label className="text-[14px] font-medium text-tinta" htmlFor="dni-marca">DNI del trabajador</label>
          <input ref={entrada} id="dni-marca" type="text" inputMode="numeric" enterKeyHint="done" autoComplete="off" placeholder="8 dígitos"
            value={dni} aria-describedby="dni-digitos" readOnly={ocupado || abriendoCamara}
            onFocus={() => setCamara(null)}
            onChange={(e) => {
              identificar(undefined)
              setDni(e.target.value.replace(/\D/g, '').slice(0, 8))
              setError('')
              setResultado(null)
            }}
            className="h-16 min-w-0 w-full border border-reja-2 bg-hoja px-3 text-[26px] font-medium tracking-wider text-tinta outline-none placeholder:text-[20px] placeholder:font-normal placeholder:tracking-normal placeholder:text-tinta-3 focus:border-azul focus:ring-1 focus:ring-azul" />
          {actual && <p className="font-semibold text-verde-3">{actual.nombre}{!opciones.length && ' · Sin turnos activos'}</p>}
          <span id="dni-digitos" className="sr-only">Escribe los 8 dígitos del DNI.</span>
          <Boton type="submit" variante="guardar" icono={mdiArrowRight} className="min-h-11 w-full sm:w-auto sm:justify-self-start"
            cargando={ocupado && !!dni} disabled={abriendoCamara || !actual || !opciones.length}>
            Registrar {tipoNombre[seleccion.tipo].toLowerCase()}
          </Boton>
        </form>

        <div className="grid content-start gap-2 border-t border-reja p-3 sm:p-4 md:border-t-0 md:border-l">
          <div>
            <h3 className="text-[14px] font-medium text-tinta">Escanear código</h3>
            <p className="text-[13px] text-tinta-2">QR o código de barras</p>
          </div>
          {camara && <camara.Camara alLeer={alLeer} />}
          <div className="flex flex-wrap gap-2">
            <Boton icono={mdiQrcodeScan} className="min-h-11 flex-1 sm:flex-none"
              disabled={ocupado} cargando={abriendoCamara} onClick={() => void abrirCamara()}>{camara ? 'Cerrar cámara' : 'Abrir cámara'}</Boton>
            <Boton icono={mdiImageOutline} className="min-h-11 flex-1 sm:flex-none"
              disabled={ocupado || abriendoCamara} onClick={() => { despertarAudio(); setCamara(null); archivo.current?.click() }}>Usar imagen</Boton>
            <input ref={archivo} type="file" accept="image/*" className="hidden" onChange={(e) => {
              const imagen = e.target.files?.[0]
              e.target.value = ''
              if (imagen) void abrirImagen(imagen)
            }} />
          </div>
        </div>
      </div>

      {error && <p role="alert" className="border-t border-reja bg-rosa-suave p-3 font-medium text-rojo-oscuro">{error}</p>}
      {resultado && (
        <div role="status" className={`flex items-center gap-3 border-t border-reja px-3 py-3 sm:px-4 ${resultado.repetida ? 'bg-gris-50 text-tinta' : 'bg-menta-suave text-verde-3'}`}>
          <Icono d={mdiCheckCircleOutline} className="size-6 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-medium">{resultado.repetida ? 'La marcación ya estaba registrada' : 'Marcación registrada'}</p>
            <p className="text-[20px] leading-tight font-semibold break-words">{resultado.marca.nombreMarcado}</p>
            <p className="mt-0.5 text-[13px]">{tipoNombre[resultado.marca.tipo]} · {HORARIOS_ASISTENCIA[resultado.marca.turno].nombre}{resultado.fecha !== hoyLima() && ` · ${fechaCorta(resultado.fecha)}`}</p>
          </div>
          <strong className="shrink-0 text-[19px] tabular-nums">{hora(resultado.marca.horaAsistencia)}</strong>
        </div>
      )}
    </Panel>
  )
}
