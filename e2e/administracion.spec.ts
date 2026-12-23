import { expect, test } from '@playwright/test'
import { CLAVE_ADMIN, apiDesde, entrar, ventaRapida, verSucursal } from './ayuda'

test.describe('administración', () => {
  test.beforeEach(async ({ page }) => {
    await entrar(page, 'Administración', CLAVE_ADMIN)
  })

  test('el panel abre con las tarjetas del día y los gráficos', async ({ page }) => {
    await expect(page.getByText('Ventas de hoy')).toBeVisible()
    await expect(page.getByText('Pedidos cobrados')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Tipo de pago' })).toBeVisible()
  })

  test('un precio se edita en la misma celda y la carta del mozo lo ve', async ({ page }) => {
    await page.getByRole('link', { name: 'Carta y precios' }).click()
    const precio = page.getByLabel('Precio').first()
    await precio.click()
    await precio.fill('16.50')
    await precio.press('Enter')
    await expect
      .poll(async () => (await apiDesde<{ familias: { productos: { variante: string; precio: number }[] }[] }>(page, '/carta')).familias[0].productos[0].precio)
      .toBe(1650)
    await precio.click()
    await precio.fill('15')
    await precio.press('Enter')
    await expect.poll(async () => (await apiDesde<{ familias: { productos: { precio: number }[] }[] }>(page, '/carta')).familias[0].productos[0].precio).toBe(1500)
  })

  test('agregar mesas para llevar de una vez', async ({ page }) => {
    // Las mesas son de cada sucursal: el dueño elige cuál mira.
    await page.getByRole('link', { name: 'Mesas' }).first().click()
    await expect(page.getByText('Las mesas son de cada sucursal. ¿De cuál?')).toBeVisible()
    await page.getByRole('button', { name: 'Plaza More' }).click()
    await expect(page.getByRole('heading', { name: 'Mesas · Plaza More' })).toBeVisible()
    const llevar = page.locator('section', { hasText: 'Para llevar · hojas L' })
    await llevar.getByLabel('Cuántas agregar').fill('2')
    await llevar.getByRole('button', { name: 'Agregar' }).click()
    await expect(page.getByText('2 pedidos para llevar agregados')).toBeVisible()
    await expect(llevar.getByRole('cell', { name: 'L12', exact: true })).toBeVisible()
  })

  test('los datos generales se guardan y encabezan cada hoja', async ({ page }) => {
    await page.getByRole('link', { name: 'Datos generales' }).click()
    const subtitulo = page.getByLabel('Subtítulo')
    await subtitulo.fill('Comida peruana')
    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByText('Datos generales guardados')).toBeVisible()
    // El dueño, en un área del local, primero dice en qué sucursal entra.
    await page.goto('/mozo')
    await page.getByRole('button', { name: 'Plaza More' }).click()
    await expect(page.getByText('Comida peruana').first()).toBeVisible()
    await page.goto('/admin/local')
    await page.getByLabel('Subtítulo').fill('Peruvian Cuisine')
    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByText('Datos generales guardados')).toBeVisible()
  })

  test('el consolidado trae el resumen y se puede descargar para Excel', async ({ page }) => {
    await ventaRapida(page, { tipo: 'SALON', numero: 24 })
    await page.getByRole('link', { name: 'Consolidado' }).click()
    await expect(page.getByText(/^[1-9]\d* notas · [1-9]\d* platos/)).toBeVisible()
    await expect(page.getByRole('cell', { name: 'M24' }).first()).toBeVisible()
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar (Excel)' }).click()])
    expect(descarga.suggestedFilename()).toMatch(/^consolidado-.*\.csv$/)
  })

  test('el dueño agrega una sucursal, la mira sola desde arriba y la desactiva', async ({ page }) => {
    await page.getByRole('link', { name: 'Sucursales' }).click()
    await page.getByRole('button', { name: 'Agregar sucursal' }).click()
    const nueva = page.getByRole('dialog', { name: 'Agregar sucursal' })
    await nueva.getByPlaceholder('Ej. Wasi Centro').fill('Sur')
    await nueva.getByRole('button', { name: 'Crear sucursal' }).click()
    await page.getByRole('dialog', { name: 'Sucursal creada' }).getByRole('button', { name: 'Después' }).click()
    // Después de Plaza More, Plaza San Cristóbal y la Sucursal 3 (apagada).
    await expect(page.getByLabel('Nombre de la sucursal').nth(3)).toHaveValue('Sur')

    // Arriba, el selector: todas o una.
    await verSucursal(page, 'Sur')
    await page.getByRole('link', { name: 'Inicio' }).click()
    await expect(page.getByText(/· Sur$/)).toBeVisible()
    await page.getByRole('link', { name: 'Mesas' }).first().click()
    await expect(page.getByRole('heading', { name: 'Mesas · Sur' })).toBeVisible()
    await expect(page.locator('section', { hasText: 'Salón · hojas M' }).getByRole('cell', { name: 'M10', exact: true })).toBeVisible()

    // Se desactiva y desaparece del selector (el panel vuelve a «todas»).
    await page.getByRole('link', { name: 'Sucursales' }).click()
    await page.getByRole('checkbox', { name: 'Activa' }).nth(3).click()
    await page.getByRole('dialog', { name: 'Desactivar sucursal' }).getByRole('button', { name: 'Desactivar' }).click()
    await expect(page.getByText('Sur desactivada')).toBeVisible()
    await page.getByRole('button', { name: 'Ver sucursal' }).click()
    await expect(page.getByRole('option', { name: /^Plaza San Cristóbal/ })).toBeVisible()
    await expect(page.getByRole('option', { name: /^Sur/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
  })

  test('Cajas y arqueos lista los turnos con su caja abierta', async ({ page }) => {
    await ventaRapida(page, { tipo: 'SALON', numero: 23 })
    await page.getByRole('link', { name: 'Cajas y arqueos' }).click()
    await expect(page.getByText('Turnos de caja').first()).toBeVisible()
    await page.getByRole('row').filter({ hasText: 'Abierta' }).first().click()
    const detalle = page.getByRole('dialog', { name: /^Caja N° \d+ · Plaza More/ })
    await expect(detalle.getByText('Arqueo de caja')).toBeVisible()
    await expect(detalle.getByText(/Notas cobradas en el turno \([1-9]/)).toBeVisible()
  })

  test('los reportes admiten fechas históricas, rangos y una tendencia anual', async ({ page }) => {
    await ventaRapida(page, { tipo: 'SALON', numero: 25 })
    await page.getByRole('link', { name: 'Cajas y arqueos' }).click()
    const periodos = page.getByRole('group', { name: 'Periodo del reporte' })
    await expect(periodos.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true')
    await periodos.getByRole('button', { name: 'Día' }).click()
    await expect(page.getByLabel('Fecha', { exact: true })).toBeVisible()
    await periodos.getByRole('button', { name: 'Mes', exact: true }).click()
    await expect(page.getByLabel('Mes', { exact: true })).toBeVisible()
    await periodos.getByRole('button', { name: 'Rango' }).click()
    await expect(page.getByLabel('Desde', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Hasta', { exact: true })).toBeVisible()
    await periodos.getByRole('button', { name: 'Año' }).click()
    await expect(page.getByRole('heading', { name: 'Tendencia de ventas por mes' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Gráfico de barras' })).toBeVisible()
    await page.getByRole('button', { name: 'Línea', exact: true }).click()
    await expect(page.getByRole('img', { name: 'Tendencia de ventas' })).toBeVisible()
    await expect(page).toHaveURL(/p=anio/)
    await page.reload()
    await expect(periodos.getByRole('button', { name: 'Año' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('el administrador anula con motivo y consulta el registro en auditoría', async ({ page }) => {
    await verSucursal(page, 'Plaza More')
    const pedido = await ventaRapida(page, { tipo: 'SALON', numero: 13 })
    await page.goto('/caja?hoja=cobrados')
    await page.getByRole('listitem').filter({ hasText: 'M13' }).first().getByRole('button').click()
    await page.getByText('Anular pedido cobrado', { exact: true }).click()
    const confirmar = page.getByRole('button', { name: 'Confirmar anulación' })
    await expect(confirmar).toBeDisabled()
    await page.getByLabel(/Motivo de la anulación/).fill('Registro duplicado en caja')
    await confirmar.click()
    await expect(page.getByText('Anulación registrada en Auditoría de cobros')).toBeVisible()
    await page.goto('/admin/auditoria-cobros')
    const fila = page.getByRole('article').filter({ hasText: 'Pedido #' + pedido.id })
    await expect(fila).toContainText('Registro duplicado en caja')
    const descarga = page.waitForEvent('download')
    await page.getByText('Descargar CSV').click()
    expect((await descarga).suggestedFilename()).toMatch(/^anulaciones-.*csv$/)
  })
})
