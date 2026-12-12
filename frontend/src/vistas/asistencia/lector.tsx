import { useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { BarcodeFormat, EncodeHintType, QRCodeWriter, type Result } from '@zxing/library'
import { FORMATO_DNI, type MedioAsistencia } from '@wasi/shared'

function leerCodigo(resultado: Result) {
  const dni = resultado.getText().trim()
  if (!FORMATO_DNI.test(dni)) throw new Error('El código debe contener únicamente los 8 dígitos del DNI.')
  return { dni, medio: resultado.getBarcodeFormat() === BarcodeFormat.QR_CODE ? 'QR' : 'BARRAS' } as const
}

export async function leerImagen(archivo: File) {
  const url = await new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onload = () => resolver(lector.result as string)
    lector.onerror = () => rechazar(new Error('No se pudo abrir la imagen.'))
    lector.readAsDataURL(archivo)
  })
  const resultado = await new BrowserMultiFormatReader().decodeFromImageUrl(url).catch(() => {
    throw new Error('No se pudo leer el código de la imagen.')
  })
  return leerCodigo(resultado)
}

export function credencialQr(dni: string, persona: string, negocio: string) {
  const ladoQr = 432
  const matriz = new QRCodeWriter().encode(dni, BarcodeFormat.QR_CODE, ladoQr, ladoQr, new Map([[EncodeHintType.MARGIN, 4]]))
  const lienzo = document.createElement('canvas')
  lienzo.width = 640
  lienzo.height = 746
  const dibujo = lienzo.getContext('2d')!
  dibujo.fillStyle = '#fff'
  dibujo.fillRect(0, 0, 640, 746)
  dibujo.fillStyle = '#274e13'
  dibujo.fillRect(0, 0, 640, 144)
  dibujo.fillStyle = '#fff'
  dibujo.font = '500 26px system-ui'
  dibujo.fillText(negocio, 46, 54, 548)
  dibujo.fillStyle = '#fff'
  dibujo.font = '700 40px system-ui'
  dibujo.fillText('Credencial de asistencia', 46, 109, 548)

  dibujo.fillStyle = '#000'
  for (let y = 0; y < ladoQr; y++) {
    for (let x = 0; x < ladoQr; x++) {
      if (matriz.get(x, y)) dibujo.fillRect(104 + x, 178 + y, 1, 1)
    }
  }

  dibujo.textAlign = 'center'
  dibujo.fillStyle = '#202124'
  dibujo.font = '700 36px system-ui'
  dibujo.fillText(persona, 320, 676, 548)
  dibujo.fillStyle = '#5f6368'
  dibujo.font = '500 27px system-ui'
  dibujo.fillText(`DNI · ${dni}`, 320, 717)
  return lienzo.toDataURL('image/png')
}

export function Camara({ alLeer }: { alLeer: (dni: string, medio: MedioAsistencia) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [estado, setEstado] = useState('Solicitando acceso a la cámara…')

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setEstado('La cámara requiere HTTPS o localhost. Puedes usar una imagen o escribir el DNI.')
      return
    }
    let activa = true
    let leido = false
    let control: IScannerControls | undefined
    const lector = new BrowserMultiFormatReader()
    void lector.decodeFromConstraints({ audio: false, video: { facingMode: { ideal: 'environment' } } }, video.current!, (resultado, _error, controles) => {
      if (!activa || leido || !resultado) return
      try {
        const { dni, medio } = leerCodigo(resultado)
        leido = true
        controles.stop()
        alLeer(dni, medio)
      } catch (error) {
        setEstado((error as Error).message)
      }
    }).then((controles) => {
      if (leido) return
      if (!activa) controles.stop()
      else {
        control = controles
        setEstado('Enmarca el código. Se registrará al leerlo.')
      }
    }).catch(() => {
      if (activa) setEstado('No se pudo activar la cámara. Revisa sus permisos o usa el DNI.')
    })
    return () => {
      activa = false
      if (!leido) control?.stop()
    }
  }, [alLeer])

  return (
    <div className="overflow-hidden border border-reja-2 bg-gris-50">
      <div className="relative">
        <video ref={video} muted playsInline className="aspect-[4/3] max-h-[48dvh] w-full bg-tinta object-contain" />
        <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="relative aspect-square h-[70%] max-h-[220px] max-w-[75%]">
            <span className="absolute top-0 left-0 size-6 border-t-[3px] border-l-[3px] border-white" />
            <span className="absolute top-0 right-0 size-6 border-t-[3px] border-r-[3px] border-white" />
            <span className="absolute bottom-0 left-0 size-6 border-b-[3px] border-l-[3px] border-white" />
            <span className="absolute right-0 bottom-0 size-6 border-r-[3px] border-b-[3px] border-white" />
          </div>
        </div>
      </div>
      <p role="status" className="px-3 py-2.5 text-center text-[13px] text-tinta-2">{estado}</p>
    </div>
  )
}
