import { useState } from 'react'
import { mdiKeyVariant, mdiLogin } from '@mdi/js'
import { Boton } from '../../componentes/boton'
import { Dialogo } from '../../componentes/dialogo'
import { api, ErrorApi } from '../../lib/api'

export type AccesoPin = { habilitado: boolean; bloqueado: boolean; activa: boolean }
export const sinPin: AccesoPin = { habilitado: false, bloqueado: false, activa: false }
export const rutaAccesoPin = '/asistencia/acceso'

const campo = 'h-12 w-full border border-reja-2 bg-hoja px-3 text-[20px] tracking-wider text-tinta outline-none focus:border-azul focus:ring-1 focus:ring-azul'
const cuatro = /^\d{4}$/
const digitos = (valor: string) => valor.replace(/\D/g, '').slice(0, 4)

export function EntradaPin({ alEntrar, alBloquear }: { alEntrar: (acceso: AccesoPin) => void; alBloquear: () => void }) {
  const [pin, setPin] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  async function entrar() {
    if (ocupado || !cuatro.test(pin)) return
    setOcupado(true)
    setError('')
    try {
      const estado = await api<AccesoPin>(`${rutaAccesoPin}/entrar`, { cuerpo: { pin }, accesoAsistencia: 'dispositivo' })
      alEntrar(estado)
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 429) alBloquear()
      else setError((e as Error).message)
      setPin('')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void entrar() }}>
      <label className="grid gap-1.5 font-medium">PIN de Asistencia
        <input aria-label="PIN de Asistencia" className={`${campo} text-center`} type="password" inputMode="numeric" autoComplete="off"
          value={pin} onChange={(e) => setPin(digitos(e.target.value))} placeholder="4 dígitos" autoFocus readOnly={ocupado} />
      </label>
      {error && <p role="alert" className="text-rojo-oscuro">{error}</p>}
      <Boton type="submit" variante="guardar" icono={mdiLogin} className="min-h-12" cargando={ocupado} disabled={!cuatro.test(pin)}>Entrar con PIN</Boton>
    </form>
  )
}

export function AjustarPin({
  acceso, alCerrar, alGuardar,
}: { acceso: AccesoPin; alCerrar: () => void; alGuardar: (estado: AccesoPin) => void }) {
  const [pin, setPin] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [actual, setActual] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const coincide = cuatro.test(pin) && pin === confirmacion

  async function guardar(quitar: boolean) {
    if (ocupado || (!quitar && (!coincide || !actual))) return
    setOcupado(true)
    setError('')
    try {
      const estado = await api<AccesoPin>(`${rutaAccesoPin}/dispositivo`, quitar
        ? { metodo: 'DELETE', accesoAsistencia: 'admin' }
        : { cuerpo: { pin, actual }, accesoAsistencia: 'admin' })
      alGuardar(estado)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <Dialogo abierto titulo="PIN de este dispositivo" alCerrar={alCerrar} botones={<>
      {acceso.habilitado && <Boton disabled={ocupado} onClick={() => void guardar(true)}>Desactivar PIN</Boton>}
      <Boton type="submit" form="pin-asistencia" variante="guardar" icono={mdiKeyVariant} cargando={ocupado} disabled={!coincide || !actual}>Guardar PIN</Boton>
    </>}>
      <p className="mb-4 text-tinta-2">Confirma tu contraseña al configurar el PIN. Luego podrás marcar asistencia con el PIN en este navegador.</p>
      <form id="pin-asistencia" className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void guardar(false) }}>
        <label className="grid gap-1.5 font-medium">Contraseña de administración
          <input className={campo} type="password" autoComplete="current-password" maxLength={72} readOnly={ocupado}
            value={actual} onChange={(e) => setActual(e.target.value)} />
        </label>
        <label className="grid gap-1.5 font-medium">Nuevo PIN de cuatro dígitos
          <input className={campo} type="password" inputMode="numeric" autoComplete="off" readOnly={ocupado} value={pin} onChange={(e) => setPin(digitos(e.target.value))} />
        </label>
        <label className="grid gap-1.5 font-medium">Repite el PIN
          <input className={campo} type="password" inputMode="numeric" autoComplete="off" readOnly={ocupado} value={confirmacion} onChange={(e) => setConfirmacion(digitos(e.target.value))} />
        </label>
        {cuatro.test(confirmacion) && !coincide && <p className="text-rojo-oscuro">Los PIN deben coincidir.</p>}
        {error && <p role="alert" className="text-rojo-oscuro">{error}</p>}
      </form>
    </Dialogo>
  )
}
