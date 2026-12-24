import { toCanvas } from 'html-to-image'

// 512 puntos caben tanto en cabezales de 512 como de 576 puntos para rollo de 80 mm.
const ANCHO_TERMICO = 512
const FILAS_POR_BLOQUE = 128
const MAX_BYTES_INTENT = 200_000

/** Genera una imagen del ticket y la misma imagen en instrucciones ESC/POS. */
export async function prepararTicketTermico(ticket: HTMLDivElement) {
  const copia = ticket.cloneNode(true) as HTMLDivElement
  copia.classList.add('capturar-ticket')
  copia.setAttribute('aria-hidden', 'true')
  document.body.append(copia)
  try {
    const { width, height } = copia.getBoundingClientRect()
    const alto = Math.ceil((height * ANCHO_TERMICO) / width)
    const lienzo = await toCanvas(copia, {
      backgroundColor: '#fff',
      canvasWidth: ANCHO_TERMICO,
      canvasHeight: alto,
      pixelRatio: 1,
      skipFonts: true,
      style: { position: 'static' },
    })
    return { imagen: lienzo.toDataURL('image/png'), enlace: enlaceRawBT(lienzo) }
  } finally {
    copia.remove()
  }
}

function enlaceRawBT(lienzo: HTMLCanvasElement) {
  const { width, height } = lienzo
  const anchoBytes = Math.ceil(width / 8)
  const bloques = Math.ceil(height / FILAS_POR_BLOQUE)
  const largo = anchoBytes * height + 8 * bloques + 9
  // Para documentos muy largos queda disponible descargar o compartir la imagen completa.
  if (largo > MAX_BYTES_INTENT || width !== ANCHO_TERMICO) return null

  const contexto = lienzo.getContext('2d')
  if (!contexto) return null
  const pixeles = contexto.getImageData(0, 0, width, height).data
  const datos = new Uint8Array(largo)
  // ESC @ inicializa. ESC a 1 centra en el ancho imprimible de la ticketera.
  datos.set([0x1b, 0x40, 0x1b, 0x61, 1])
  let destino = 5
  for (let y = 0; y < height; y += FILAS_POR_BLOQUE) {
    const filas = Math.min(FILAS_POR_BLOQUE, height - y)
    // GS v 0, escala 1:1. El alto va en puntos y el ancho en bytes.
    datos.set([0x1d, 0x76, 0x30, 0, anchoBytes, 0, filas, 0], destino)
    destino += 8
    for (let fila = 0; fila < filas; fila++) {
      for (let x = 0; x < width; x++) {
        const p = ((y + fila) * width + x) * 4
        if (pixeles[p] + pixeles[p + 1] + pixeles[p + 2] < 540) {
          datos[destino + fila * anchoBytes + (x >> 3)] |= 0x80 >> (x % 8)
        }
      }
    }
    destino += filas * anchoBytes
  }
  // GS V 66 0 hace avanzar hasta la cuchilla y solicita corte parcial.
  datos.set([0x1d, 0x56, 66, 0], destino)
  let binario = ''
  for (let i = 0; i < datos.length; i += 8192) {
    binario += String.fromCharCode(...datos.subarray(i, i + 8192))
  }
  return `intent:base64,${btoa(binario)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`
}
