import { expect, test } from '@playwright/test'
import { PIN, abrirCajaSiHaceFalta, entrar } from './ayuda'
import { probarPagosCompartidos } from './pagos-compartidos-ayuda'

test('en el celular se cobra una mesa compartida con vuelto por persona', async ({ page }) => {
  await probarPagosCompartidos(page, 'celular')
})

test('en el celular los desplegables suben desde abajo y la nota se guarda', async ({ page }) => {
  await entrar(page, 'Mozo', PIN.MOZO)
  await page.locator('main').getByTitle('Mesa 9 · Libre').click()
  await page.getByRole('button', { name: 'Producto' }).last().click()
  const hoja = page.getByRole('dialog', { name: 'Producto' })
  await expect(hoja).toBeVisible()
  await hoja.getByRole('option', { name: /^Emolientes/ }).click()
  await page.getByRole('dialog', { name: 'Emolientes' }).getByRole('option', { name: /^Especial/ }).click()
  await expect(page.getByText('S/ 6.00')).toBeVisible()
  // El buscador encuentra el plato directo («hawa», no todas las sHAWArmas) y se elige de un toque.
  await page.getByRole('button', { name: 'Producto' }).last().click()
  await page.getByRole('dialog', { name: 'Producto' }).getByRole('searchbox').fill('hawa')
  await expect(page.getByRole('dialog', { name: 'Producto' }).getByRole('option', { name: /^Shawarma Clásica/ })).toHaveCount(0)
  await page.getByRole('dialog', { name: 'Producto' }).getByRole('option', { name: /^Shawarma Hawaiana/ }).click()
  await expect(page.getByRole('dialog', { name: 'Producto' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText(/Guardado\. Enviado a Cocina 3, Cocina 2|Guardado\. Enviado a Cocina 2, Cocina 3/)).toBeVisible()
  // Las pestañas del libro al pie: la de esta mesa ya tiene su franja de color.
  await expect(page.getByRole('link', { name: 'M9' })).toHaveAttribute('aria-current', 'page')
})

test('en el celular, caja abre la nota a pantalla completa y la cobra con Yape', async ({ page }) => {
  await page.addInitScript(() => {
    const pantalla = window as Window & { impresiones: number }
    pantalla.impresiones = 0
    window.print = () => { pantalla.impresiones++ }
  })
  const impresiones = () => page.evaluate(() => (window as Window & { impresiones: number }).impresiones)
  await entrar(page, 'Caja', PIN.CAJA)
  await abrirCajaSiHaceFalta(page)
  // Caja también anota: un pedido para llevar del mostrador.
  await page.getByRole('link', { name: 'Anotar pedido' }).first().click()
  await page.locator('main').getByTitle('Llevar 7 · Libre').click()
  await page.getByRole('button', { name: 'Producto' }).last().click()
  await page.getByRole('dialog', { name: 'Producto' }).getByRole('option', { name: /^Emolientes/ }).click()
  await page.getByRole('dialog', { name: 'Emolientes' }).getByRole('option', { name: /^Especial/ }).click()
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText(/Guardado\. Enviado a Cocina 3/)).toBeVisible()

  // De vuelta en caja: la nota está en la lista y se abre sola en la pantalla.
  await page.getByRole('link', { name: 'Caja' }).first().click()
  await page.getByRole('listitem').filter({ hasText: 'L7' }).getByRole('button').click()
  await expect(page.getByRole('button', { name: 'Todas las notas' })).toBeVisible()
  await page.getByRole('button', { name: 'Tipo de pago' }).click()
  await page.getByRole('dialog', { name: 'Tipo de pago' }).getByRole('option', { name: 'Yape' }).click()
  await page.getByRole('button', { name: 'Cobrar S/ 6.00' }).click()
  await page.getByRole('dialog', { name: 'Cobrar Llevar 7' }).getByRole('button', { name: 'Cobrar S/ 6.00' }).click()
  await expect(page.getByText('Cobrado', { exact: true })).toBeVisible()
  await expect(page.getByText('PAGADO').first()).toBeVisible()

  const impresion = page.getByRole('dialog', { name: 'Imprimir ticket en Android' })
  await expect.poll(impresiones).toBe(1)
  await expect(impresion).toBeHidden()

  await page.getByRole('link', { name: 'Cobrados', exact: true }).click()
  const fila = page.getByRole('listitem').filter({ has: page.getByText('L7', { exact: true }) })
  await fila.getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Reimprimir comprobante' }).click()
  await expect.poll(impresiones).toBe(2)
  await expect(impresion).toBeHidden()
  await fila.getByRole('button').click()
  await page.getByRole('menuitem', { name: 'Opciones de impresión' }).click()

  // El envío directo a RawBT conserva el largo de la imagen térmica.
  const directo = impresion.getByRole('link', { name: 'Imprimir con RawBT' })
  await expect(directo).toBeVisible()
  const enlace = (await directo.getAttribute('href'))!
  expect(enlace).toMatch(/#Intent;scheme=rawbt;package=ru\.a402d\.rawbtprinter;end;$/)
  const datos = Buffer.from(enlace.slice('intent:base64,'.length, enlace.indexOf('#Intent')), 'base64')
  expect([...datos.subarray(0, 11)]).toEqual([27, 64, 27, 97, 1, 29, 118, 48, 0, 64, 0])
  let destino = 5
  let alto = 0
  while (datos[destino + 1] === 118) {
    const filas = datos.readUInt16LE(destino + 6)
    alto += filas
    destino += 8 + filas * 64
  }
  const vista = impresion.getByRole('img', { name: 'Vista previa del ticket' })
  await expect.poll(() => vista.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(alto)
  expect(await vista.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512)
  expect([...datos.subarray(destino)]).toEqual([29, 86, 66, 0])
  await impresion.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await page.getByRole('link', { name: 'Arqueo', exact: true }).click()
  await page.getByRole('button', { name: 'Imprimir arqueo' }).click()
  await expect.poll(impresiones).toBe(3)
  await expect(impresion).toBeHidden()
  await page.getByRole('button', { name: 'Opciones de impresión' }).click()
  await expect(impresion.getByRole('link', { name: 'Imprimir con RawBT' })).toBeVisible()
  expect(await impresiones()).toBe(3)
})
