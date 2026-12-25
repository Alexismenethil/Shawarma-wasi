import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { mdiCheckCircleOutline, mdiFullscreen, mdiMapMarkerOutline } from '@mdi/js'
import { HORARIOS_ASISTENCIA, type RegistroAsistencia, type TurnoAsistencia, type TipoMarcaAsistencia } from '@wasi/shared'
import { Logo } from '../../componentes/marca'
import { Boton } from '../../componentes/boton'
import { Icono } from '../../componentes/icono'
import { api, ErrorApi } from '../../lib/api'
import { hora } from '../../lib/formato'

const personal = <T,>(ruta: string, cuerpo?: unknown) =>
  api<T>('/asistencia/personal/' + ruta, { cuerpo, accesoAsistencia: 'dispositivo' })
type Local = { id: number; nombre: string }
type Datos = {
  nombre: string; trabajadorId: number; local: Local; locales: Local[]; indice: number
  pendientes: { turno: TurnoAsistencia; tipo: TipoMarcaAsistencia; hora: string; fecha: string }[]
}
const campo = 'mt-1 block w-full rounded-xl border border-reja-2 bg-white px-3 py-3 text-base font-semibold'
const accion = (tipo: TipoMarcaAsistencia) => tipo === 'INGRESO' ? 'Ingreso' : 'Salida'

async function imagenQr(url: string) {
  const { QRCodeWriter, BarcodeFormat } = await import('@zxing/library')
  const matriz = new QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, 576, 576, new Map())
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 576
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 576, 576)
  ctx.fillStyle = '#10291d'
  for (let y = 0; y < 576; y++) for (let x = 0; x < 576; x++) if (matriz.get(x,y)) ctx.fillRect(x,y,1,1)
  return canvas.toDataURL()
}

export function Visor() {
  const { id } = useParams()
  const [qr, mostrar] = useState<{ imagen: string; nombre: string; fin: number; codigo: string }>()
  const [error, avisar] = useState('')
  const [ahora, tick] = useState(Date.now)
  useEffect(() => {
    let cerrado = false
    let reloj: number
    const intervalo = window.setInterval(() => tick(Date.now()), 1000)
    let lote: { codigos: string[]; intervalo: number; local: Local; inicio: number } | undefined
    let pendiente = false
    async function renovar() {
      if (cerrado || document.hidden || pendiente) return
      pendiente = true
      clearTimeout(reloj)
      try {
        const clave = location.hash.slice(1)
        if (clave) {
          await personal('activar/' + id, { clave })
          history.replaceState(null, '', location.pathname)
        }
        // Solo en memoria de esta pestaña. Al volver de suspensión se omiten los QR caducados.
        if (!lote || Date.now() < lote.inicio || Date.now() >= lote.inicio + lote.intervalo * lote.codigos.length) {
          const datos = await personal<{codigos: string[]; intervalo: number; local: Local}>('visor/' + id)
          lote = { ...datos, inicio: Date.now() }
        }
        const { inicio, local, intervalo, codigos } = lote
        const indice = Math.floor((Date.now() - inicio) / intervalo)
        const fin = inicio + (indice + 1) * intervalo
        const codigo = codigos[indice]
        const imagen = await imagenQr(location.origin + '/marcar#' + codigo)
        if (cerrado) return
        tick(Date.now())
        mostrar({ imagen, codigo, nombre: local.nombre, fin })
        avisar('')
        reloj = window.setTimeout(renovar, Math.max(0, fin - Date.now()))
      } catch (e) {
        if (cerrado) return
        avisar((e as Error).message)
        if (!(e instanceof ErrorApi && e.estado === 403)) reloj = window.setTimeout(renovar, 30000)
      } finally { pendiente = false }
    }
    const visibilidad = () => {
      clearTimeout(reloj)
      if (!document.hidden) void renovar()
    }
    document.addEventListener('visibilitychange', visibilidad)
    reloj = window.setTimeout(renovar, 0)
    return () => {
      cerrado = true
      document.removeEventListener('visibilitychange', visibilidad)
      clearTimeout(reloj)
      clearInterval(intervalo)
    }
  }, [id])
  const segundos = qr ? Math.min(118, Math.max(0, Math.ceil((qr.fin - ahora) / 1000))) : 0
  return <main className="grid min-h-dvh place-items-center bg-[#103d2e] p-5 text-center text-white">
    <div className="grid justify-items-center gap-3">
      <div className="flex items-center gap-3 text-sm font-semibold tracking-widest uppercase"><Logo className="size-9" /> Shawarma Wasi</div>
      {error ? <p role="alert">{error}</p> : qr && segundos > 0 ? <>
        <h1 className="flex items-center gap-1 text-2xl font-bold sm:text-4xl"><Icono d={mdiMapMarkerOutline} className="size-7" />{qr.nombre}</h1>
        <p className="text-lg text-emerald-100">Escanea con tu cámara para marcar asistencia</p>
        <img className="w-[min(85vw,55dvh,540px)] rounded-3xl shadow-xl" src={qr.imagen} alt="QR de asistencia" />
        <div className="h-1.5 w-48 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-lime-300" style={{width: segundos / 1.18 + '%'}} /></div>
        <p className="tabular-nums">Se renueva en {Math.floor(segundos/60)}:{String(segundos%60).padStart(2,'0')}</p>
        {location.hostname === "localhost" && <a className="underline" target="_blank" rel="noopener noreferrer" href={"/marcar#" + qr.codigo}>Simular escaneo en esta Mac</a>}
        {document.fullscreenEnabled && <button className="flex items-center gap-1 p-2 text-sm text-emerald-100" onClick={() => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()}><Icono d={mdiFullscreen} className="size-5" />Pantalla completa</button>}
      </> : <p>Preparando QR…</p>}
    </div>
  </main>
}

export function Personal() {
  const [codigo] = useState(() => location.hash.slice(1))
  const [datos, mostrar] = useState<Datos>()
  const [indice, elegir] = useState(0)
  const [local, cambiar] = useState(0)
  const [login, ingresar] = useState(false)
  const [error, avisar] = useState('')
  const [fin, terminar] = useState<RegistroAsistencia>()
  const [ocupado, esperar] = useState(false)
  async function ejecutar(fn: () => Promise<void>) {
    esperar(true)
    avisar('')
    try { await fn() } catch (e) {
      if (e instanceof ErrorApi && e.estado === 401) {
        ingresar(true)
        mostrar(undefined)
        if (login) avisar(e.message)
      } else {
        if (e instanceof ErrorApi && e.estado === 410) mostrar(undefined)
        avisar((e as Error).message)
      }
    } finally { esperar(false) }
  }
  async function consultar() {
    const d = await personal<Datos>('opciones', { codigo })
    mostrar(d)
    elegir(d.indice)
    cambiar(d.local.id)
    ingresar(false)
  }
  useEffect(() => {
    history.replaceState(null, '', location.pathname)
    if (codigo) void ejecutar(consultar)
    else avisar('Escanea el QR de tu sucursal con la cámara del celular.')
    const recargar = () => location.reload()
    window.addEventListener('hashchange', recargar)
    return () => window.removeEventListener('hashchange', recargar)
  }, [])
  const marca = datos?.pendientes[indice]
  return <main className="grid min-h-dvh place-items-center bg-gradient-to-b from-emerald-100 to-fondo p-4">
    <section className="grid w-full max-w-[420px] gap-5 rounded-3xl bg-white p-6 shadow-lg">
      <header className="flex items-center gap-3"><Logo className="size-11" /><div><p className="text-xs font-bold tracking-widest text-verde-3 uppercase">Shawarma Wasi</p>
        <h1 className="text-xl font-bold">Mi asistencia</h1></div></header>
      {login && <form className="grid gap-4" onSubmit={e => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        void ejecutar(async () => {
          await personal('entrar', { dni: form.get('dni'), pin: form.get('pin') })
          ingresar(false)
          await consultar()
        })
      }}>
        <p className="text-sm text-tinta-2">Ingresa en tu celular personal. Recordaremos tu perfil durante 30 días.</p>
        <label>DNI<input className={campo} name="dni" autoComplete="username" required inputMode="numeric" pattern="[0-9]{8}" maxLength={8} placeholder="8 dígitos" /></label>
        <label>PIN personal<input className={campo} name="pin" type="password" autoComplete="current-password" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6 dígitos" /></label>
        <Boton type="submit" variante="oscuro" className="min-h-12" cargando={ocupado}>Continuar</Boton>
      </form>}
      {datos && <>
        <div className="rounded-xl bg-menta-suave p-4 text-verde-3"><p className="text-sm">Perfil personal</p><strong className="text-xl">{datos.nombre}</strong></div>
        {fin ? <div role="status" className="grid justify-items-center gap-2 text-center">
          <Icono d={mdiCheckCircleOutline} className="size-14 text-verde-2" />
          <strong>{fin.repetida ? 'Ya estaba registrado' : 'Asistencia registrada'}</strong>
          <p>{accion(fin.marca.tipo)} · {HORARIOS_ASISTENCIA[fin.marca.turno].nombre} · {hora(fin.marca.horaAsistencia)}</p>
          <p className="text-sm text-tinta-2">Puedes cerrar esta ventana.</p>
        </div> : marca ? <>
          <label>Sucursal<select className={campo} value={local} onChange={e => cambiar(+e.target.value)}>
            {datos.locales.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></label>
          <label>Marcación<select className={campo} value={indice} onChange={e => elegir(+e.target.value)}>
            {datos.pendientes.map((o,i) => <option key={i} value={i}>{accion(o.tipo)} · {HORARIOS_ASISTENCIA[o.turno].nombre} · {o.hora}</option>)}</select></label>
          <Boton variante="oscuro" className="min-h-14" cargando={ocupado} onClick={() => ejecutar(async () => {
            terminar(await personal<RegistroAsistencia>('marcar', { codigo, trabajadorId: datos.trabajadorId, sucursalId: local, turno: marca.turno, tipo: marca.tipo }))
          })}>Confirmar {accion(marca.tipo).toLowerCase()}</Boton>
        </> : <p>No tienes marcaciones pendientes para tus turnos activos.</p>}
        <Boton variante="plano" disabled={ocupado} onClick={() => ejecutar(async () => {
          await personal('salir', {})
          location.replace('/marcar')
        })}>Cerrar sesión personal</Boton>
      </>}
      {!datos && !login && !error && <p>Consultando tu turno…</p>}
      {error && <p role="alert" className="rounded-xl bg-rosa-suave p-3 text-rojo-oscuro">{error}</p>}
    </section>
  </main>
}
