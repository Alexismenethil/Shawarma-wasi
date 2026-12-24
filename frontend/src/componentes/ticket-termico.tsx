import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Ajusta el largo del papel de 80 mm al contenido que se va a imprimir. */
export function TicketTermico({ children }: { children: ReactNode }) {
  const ticket = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const copia = ticket.current
    if (!copia) return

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
  }, [])

  return createPortal(
    <div ref={ticket} className="ticket-termico font-sans text-[11px] leading-snug text-black">
      {children}
    </div>,
    document.body,
  )
}
