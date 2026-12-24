import { expect, test } from '@playwright/test'
import { CLAVE_ADMIN, PIN, abrirCajaSiHaceFalta, apiDesde, entrar } from './ayuda'
import { imprimirTicket } from './impresion-ayuda'

const soles = (c: number) => (c / 100).toFixed(2)

test('caja: arqueo, observación sobre las ventas y reapertura', async ({ page, browser, baseURL }, testInfo) => {
  await entrar(page, 'Caja', PIN.CAJA)
  await abrirCajaSiHaceFalta(page)

  // Un egreso del cajón
  await page.getByRole('link', { name: 'Ingresos y egresos' }).click()
  await page.getByLabel('Monto').fill('12.50')
  await page.getByLabel('Concepto').fill('Pan del día')
  await page.getByRole('button', { name: 'Anotar' }).click()
  await expect(page.getByText('Egreso de S/ 12.50 anotado')).toBeVisible()
  await expect(page.getByText('Pan del día')).toBeVisible()

  // El arqueo lo descuenta al momento
  await page.getByRole('link', { name: 'Arqueo y cierre' }).click()
  const { abierta } = await apiDesde<{ abierta: { id: number; esperado: number; egresos: number; abiertaEn: string } }>(page, '/caja')
  expect(abierta.egresos).toBeGreaterThanOrEqual(1250)
  await expect(page.getByText(`S/ ${soles(abierta.esperado)}`).first()).toBeVisible()
  const parcial = await imprimirTicket(page)
  expect(parcial.largo).toBeLessThan(130)
  await testInfo.attach('Arqueo parcial', { body: parcial.pdf, contentType: 'application/pdf' })

  // Cierre: se cuenta solo el total, falta S/ 1.00, se explica y se cierra
  await page.getByRole('button', { name: 'Cerrar caja' }).click()
  await page.getByRole('radio', { name: 'Solo el total' }).click()
  await page.getByLabel('Total contado').fill(soles(abierta.esperado - 100))
  await expect(page.getByRole('status').filter({ hasText: 'Falta' })).toContainText('1.00')
  // Por defecto todo lo contado queda en la caja; solo si se saca dinero se escribe cuánto.
  await expect(page.getByLabel('Queda en caja')).toHaveText(`S/ ${soles(abierta.esperado - 100)}`)
  await page.getByLabel('Se retira').fill('5')
  await expect(page.getByLabel('Queda en caja')).toHaveText(`S/ ${soles(abierta.esperado - 100 - 500)}`)
  await page.getByPlaceholder(/Ej\. Se pagó al proveedor/).fill('Se dio vuelto de más')
  const observacionVentas = 'Lluvia y viento desde las 6 p. m., con menos clientes.'
  const campoVentas = page.getByRole('textbox', { name: 'Observación sobre las ventas (opcional)' })
  await campoVentas.fill(observacionVentas)
  // El cierre muestra lo vendido por tipo de pago, no solo el total, y al pie las ventas más el fondo.
  await expect(page.getByText('Vendido en este turno')).toBeVisible()
  await expect(page.getByText(/^Ventas \+ fondo inicial/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar caja' }).last().click()
  // Si otras pruebas dejaron mesas sin cobrar, primero se avisa.
  const sinCobrar = page.getByRole('dialog', { name: 'Mesas sin cobrar' })
  const cierre = page.getByRole('dialog', { name: 'Cerrar caja' })
  await expect(sinCobrar.or(cierre)).toBeVisible()
  if (await sinCobrar.isVisible()) await sinCobrar.getByRole('button', { name: 'Cerrar igual' }).click()
  await cierre.getByRole('button', { name: 'Cerrar caja' }).click()
  await expect(page.getByText('Caja cerrada · Falta S/ 1.00')).toBeVisible()

  // Cerrada: se ve el último cierre con su arqueo, y se reabre (fue un error)
  await expect(page.getByText('Apertura de caja')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Último cierre' })).toBeVisible()
  await expect(page.getByText('Observación: Se dio vuelto de más')).toBeVisible()
  await expect(page.getByText(observacionVentas)).toBeVisible()
  const cierreImpreso = await imprimirTicket(page)
  expect(cierreImpreso.largo).toBeGreaterThan(parcial.largo)
  await testInfo.attach('Cierre de caja', { body: cierreImpreso.pdf, contentType: 'application/pdf' })

  const admin = await browser.newPage({ baseURL })
  try {
    await entrar(admin, 'Administración', CLAVE_ADMIN)
    const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date(abierta.abiertaEn))
    await admin.goto(`/admin/reporte-diario?fecha=${fecha}`)
    await expect(admin.getByText(observacionVentas)).toBeVisible()
    await admin.goto(`/admin/ventas?desde=${fecha}&hasta=${fecha}`)
    await expect(admin.getByText(observacionVentas)).toBeVisible()
    await admin.goto(`/admin/cajas?caja=${abierta.id}`)
    await expect(admin.getByRole('dialog').getByText(observacionVentas)).toBeVisible()
  } finally {
    await admin.close()
  }

  await page.getByRole('button', { name: 'Reabrir caja' }).click()
  await page.getByRole('dialog', { name: 'Reabrir caja' }).getByRole('button', { name: 'Reabrir caja' }).click()
  await expect(page.getByText('Caja reabierta')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Hojas' })).toBeVisible()

  // Al salir con la caja abierta, el sistema lo recuerda
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  const aviso = page.getByRole('dialog', { name: 'La caja sigue abierta' })
  await expect(aviso).toBeVisible()
  await aviso.getByRole('button', { name: 'Cerrar caja' }).click()
  await expect(page).toHaveURL(/hoja=arqueo/)
  await expect(page.getByText('1. ¿Cuánto hay en el cajón?')).toBeVisible()
  await expect(campoVentas).toHaveValue(observacionVentas)
})
