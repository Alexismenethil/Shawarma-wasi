import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prisma } from '../src/db.js'
import { horarioDeMarca } from '../src/servicios/asistencia.js'
import { Cliente, conApi, ingresar } from './ayuda.js'

const app = conApi()

test('redondea solo el ingreso anticipado y la salida tardía en hora de Lima', () => {
  const casos = [
    ['MANANA', 'INGRESO', '07:30:12', '08:00:00'],
    ['MANANA', 'INGRESO', '08:12:34', '08:12:34'],
    ['MANANA', 'SALIDA', '12:00:25', '12:00:25'],
    ['MANANA', 'SALIDA', '13:30:41', '13:00:00'],
    ['TARDE', 'INGRESO', '16:30:10', '17:00:00'],
    ['TARDE', 'INGRESO', '17:14:27', '17:14:27'],
    ['TARDE', 'SALIDA', '22:30:15', '22:30:15'],
    ['TARDE', 'SALIDA', '23:30:12', '23:00:00'],
  ] as const
  for (const [turno, tipo, real, acreditada] of casos) {
    const exacta = new Date(`2026-12-12T${real}-05:00`)
    const marca = horarioDeMarca(exacta, turno, tipo)
    assert.equal(marca.fecha, '2026-12-12')
    assert.equal(Number(marca.horaAsistencia), Date.parse(`2026-12-12T${acreditada}-05:00`))
    assert.equal(Number(exacta), Date.parse(`2026-12-12T${real}-05:00`))
  }
})

test('la salida de tarde a medianoche se registra en la fecha de ese turno', () => {
  const exacta = new Date('2026-12-13T00:00:14.183-05:00')
  const { fecha, horaAsistencia } = horarioDeMarca(exacta, 'TARDE', 'SALIDA')
  assert.equal(fecha, '2026-12-12')
  assert.equal(horaAsistencia.toISOString(), '2026-12-13T04:00:00.000Z')
  assert.equal(exacta.toISOString(), '2026-12-13T05:00:14.183Z')
})

test('registro y auditoría requieren administrador y la primera marca se conserva en dos dispositivos', async () => {
  const anonimo = new Cliente(app.url)
  const mozo = await ingresar(app.url, 'MOZO')
  const admin = await ingresar(app.url, 'ADMIN')
  const dni = '01234567'
  const trabajador = { nombre: 'Trabajadora de prueba', dni }
  const envio = { dni, turno: 'MANANA', tipo: 'INGRESO', medio: 'QR' }
  for (const ruta of ['/asistencia/auditoria', '/asistencia/marcas', '/asistencia/trabajadores']) {
    assert.equal((await anonimo.get(ruta)).estado, 401)
    assert.equal((await mozo.get(ruta)).estado, 403)
    assert.equal((await mozo.post(ruta === '/asistencia/auditoria' ? '/asistencia/marcas' : ruta, envio)).estado, 403)
  }
  assert.equal((await admin.get('/asistencia/marcas?fecha=2026-02-30')).estado, 400)
  assert.equal((await admin.post('/asistencia/trabajadores', { ...trabajador, dni: 1234567 })).estado, 400)
  assert.equal((await admin.post('/asistencia/marcas', envio)).estado, 404)
  const { estado, datos } = await admin.post('/asistencia/trabajadores', trabajador)
  assert.equal(estado, 201)
  assert.equal(datos.dni, dni)
  assert.equal((await admin.post('/asistencia/trabajadores', trabajador)).estado, 409)
  const inicio = Date.now()
  const respuestas = await Promise.all([
    admin.post('/asistencia/marcas', envio),
    admin.en(null).post('/asistencia/marcas', { ...envio, medio: 'DNI' }),
  ])
  const [creada, repetida] = respuestas.sort((a, b) => b.estado - a.estado)
  assert.equal(creada.estado, 201, creada.texto)
  assert.equal(repetida.estado, 200, repetida.texto)
  assert.equal(creada.datos.repetida, false)
  assert.equal(repetida.datos.repetida, true)
  assert.deepEqual(repetida.datos.marca, creada.datos.marca)

  const consulta = `?fecha=${creada.datos.fecha}`
  const marcas = await admin.get('/asistencia/marcas' + consulta)
  assert.deepEqual(marcas.datos, { fecha: creada.datos.fecha, marcas: [creada.datos.marca] })
  assert.equal('horaExacta' in marcas.datos.marcas[0], false)
  const auditoria = await admin.get('/asistencia/auditoria' + consulta)
  assert.equal(auditoria.datos.marcas.length, 1)
  const [marca] = auditoria.datos.marcas
  assert.equal(marca.dniMarcado, dni)
  assert.ok(marca.registradaPor.id > 0)
  assert.ok(Date.parse(marca.horaExacta) >= inicio && Date.parse(marca.horaExacta) <= Date.now())
  assert.equal(marca.horaAsistencia, creada.datos.marca.horaAsistencia)

  assert.equal((await admin.patch(`/asistencia/trabajadores/${datos.id}`, { ...trabajador, activo: false })).estado, 200)
  assert.equal((await admin.post('/asistencia/marcas', { ...envio, tipo: 'SALIDA' })).estado, 404)
  assert.equal((await admin.get('/asistencia/auditoria' + consulta)).datos.marcas.length, 1)
})

test('la auditoría limita cada bloque y recorre marcas con la misma hora sin saltos', async () => {
  const admin = await ingresar(app.url, 'ADMIN')
  const actor = await prisma.usuario.findFirstOrThrow({ where: { rol: 'ADMIN', activo: true }, select: { id: true } })
  const personas = await prisma.trabajadorAsistencia.createManyAndReturn({
    data: Array.from({ length: 53 }, (_, i) => ({ nombre: `Auditoría ${i}`, dni: `99${String(i).padStart(6, '0')}` })),
    select: { id: true, nombre: true, dni: true },
  })
  const fecha = new Date('2026-12-01')
  const horaExacta = new Date('2026-12-01T14:00:00Z')
  await prisma.marcaAsistencia.createMany({
    data: personas.map((p) => ({
      trabajadorId: p.id, nombreMarcado: p.nombre, dniMarcado: p.dni, registradaPorId: actor.id,
      fecha, turno: 'MANANA', tipo: 'INGRESO', medio: 'DNI', horaExacta, horaAsistencia: horaExacta,
    })),
  })

  const ruta = '/asistencia/auditoria?fecha=2026-12-01'
  const primero = (await admin.get(ruta)).datos
  assert.equal(primero.marcas.length, 50)
  assert.equal(primero.siguiente, primero.marcas.at(-1).id)
  const segundo = (await admin.get(`${ruta}&despues=${primero.siguiente}`)).datos
  assert.equal(segundo.marcas.length, 3)
  assert.equal(segundo.siguiente, null)
  const ids = [...primero.marcas, ...segundo.marcas].map((m) => m.id)
  assert.equal(new Set(ids).size, 53)
  assert.deepEqual(ids, ids.toSorted((a, b) => b - a))
})
