import { expect, type Page } from '@playwright/test'

export async function imprimirTicket(page: Page) {
  const pdf = await page.pdf({ preferCSSPageSize: true })
  const contenido = pdf.toString('latin1')
  expect(contenido.match(/\/Type \/Page\b/g)).toHaveLength(1)

  // Chromium expresa las dimensiones del papel del PDF en puntos (72 por pulgada).
  const caja = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(contenido)
  expect(caja, 'El PDF debe declarar las dimensiones del ticket').not.toBeNull()
  const ancho = (Number(caja![1]) * 25.4) / 72
  const largo = (Number(caja![2]) * 25.4) / 72
  expect(ancho).toBeGreaterThan(79)
  expect(ancho).toBeLessThan(81)
  return { pdf, largo }
}
