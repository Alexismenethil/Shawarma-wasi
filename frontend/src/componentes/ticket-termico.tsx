import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { esAndroid, IMPRIMIR_EN_ANDROID } from '../lib/impresion'
import { Boton } from './boton'
import { Dialogo } from './dialogo'

type CopiaTermica = { imagen: string; enlace: string | null }
const RAWBT = 'https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter'

/** Ajusta el largo del papel de 80 mm al contenido que se va a imprimir. */
export function TicketTermico({ children }: { children: ReactNode }) {
  const ticket = useRef<HTMLDivElement>(null)
  const android = esAndroid()
  const [abierto, setAbierto] = useState(false)
  const [preparado, setPreparado] = useState<CopiaTermica | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const copia = ticket.current
    if (!copia) return

    if (android) {
      // Android elige su propio formato. Un alto CSS distinto puede centrar el
      // recibo en la página del servicio de impresión, agregando papel en blanco.
      const abrir = (evento: Event) => {
        if (evento.defaultPrevented) return
        evento.preventDefault()
        setPreparado(null)
        setError(false)
        setAbierto(true)
      }
      window.addEventListener(IMPRIMIR_EN_ANDROID, abrir)
      return () => window.removeEventListener(IMPRIMIR_EN_ANDROID, abrir)
    }

    const formato = document.createElement('style')
    const preparar = () => {
      copia.classList.add('medir-ticket')
      const alto = copia.getBoundingClientRect().height
      copia.classList.remove('medir-ticket')
      // 96 píxeles CSS por pulgada, 2 mm de margen por borde y 1 mm para el redondeo.
      const largo = Math.ceil((alto * 25.4) / 96) + 5
      formato.textContent = `@page { size: 80mm ${largo}mm; }`
      document.head.append(formato)
    }
    const restaurar = () => formato.remove()

    window.addEventListener('beforeprint', preparar)
    window.addEventListener('afterprint', restaurar)
    return () => {
      window.removeEventListener('beforeprint', preparar)
      window.removeEventListener('afterprint', restaurar)
      restaurar()
    }
  }, [android])

  useEffect(() => {
    const copia = ticket.current
    if (!abierto || !copia) return
    let vigente = true
    void import('../lib/impresion-termica')
      .then(({ prepararTicketTermico }) => prepararTicketTermico(copia))
      .then((resultado) => { if (vigente) setPreparado(resultado) })
      .catch(() => { if (vigente) setError(true) })
    return () => { vigente = false }
  }, [abierto])

  return (
    <>
      {createPortal(
        <div ref={ticket} className={`ticket-termico font-sans text-[11px] leading-snug text-black ${android ? 'ticket-android' : ''}`}>
          {children}
        </div>,
        document.body,
      )}
      {android && (
        <Dialogo
          abierto={abierto}
          titulo="Imprimir ticket en Android"
          alCerrar={() => setAbierto(false)}
          botones={
            <>
              <Boton onClick={() => {
                setAbierto(false)
                window.print()
              }}>Impresión de Android</Boton>
              {preparado?.enlace && (
                  <a className="boton boton-cobrar" href={preparado.enlace}>Imprimir con RawBT</a>
              )}
            </>
          }
        >
          <p className="mb-3">Usa RawBT con la ticketera de 80 mm para imprimir a tamaño real con el largo del ticket.</p>
          <a href={RAWBT} target="_blank" rel="noreferrer" className="text-azul underline">RawBT en Google Play</a>
          {error && <p className="mt-3" role="alert">No se pudo preparar la imagen. Puedes usar Impresión de Android.</p>}
          {!preparado && !error && <p className="mt-3" role="status">Preparando el ticket…</p>}
          {preparado && (
            <>
              {!preparado.enlace && <p className="mt-3">Para este ticket largo, guarda la imagen y ábrela desde RawBT.</p>}
              <a href={preparado.imagen} download="ticket-shawarma-wasi.png" className="ml-3 text-azul underline">Guardar imagen</a>
              <img src={preparado.imagen} alt="Vista previa del ticket" className="mx-auto mt-4 w-full max-w-[72mm] border border-reja bg-white" />
            </>
          )}
        </Dialogo>
      )}
    </>
  )
}
