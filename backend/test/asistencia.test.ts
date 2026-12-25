import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prisma } from '../src/db.js'
import { horarioDeMarca } from '../src/servicios/asistencia.js'
import { ADMIN, Cliente, conApi, ingresar } from './ayuda.js'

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

test('el PIN se limita a marcar desde el navegador autorizado y se bloquea tras cinco fallos', async () => {
  const admin = await ingresar(app.url, 'ADMIN')
  const mozo = await ingresar(app.url, 'MOZO')
  const navegador = new Cliente(app.url)
  const acceso = '/api/asistencia/acceso'
  const pin = '0248'
  const crearPin = { pin, actual: ADMIN.clave }

  assert.equal((await mozo.pedir('POST', `${acceso}/dispositivo`, crearPin)).estado, 403)
  assert.equal((await admin.pedir('POST', `${acceso}/dispositivo`, { pin, actual: 'incorrecta' })).estado, 403)
  const creado = await admin.pedir('POST', `${acceso}/dispositivo`, crearPin)
  assert.equal(creado.estado, 200, creado.texto)
  const credencial = creado.cabeceras.getSetCookie().find((c) => c.startsWith('wasi_dispositivo_asistencia='))!
  assert.match(credencial, /HttpOnly/)
  assert.match(credencial, /SameSite=Strict/)
  assert.match(credencial, /Path=\/api\/asistencia/)
  const dispositivo = credencial.split(';')[0]
  assert.equal((await navegador.pedir('POST', `${acceso}/entrar`, { pin })).estado, 401)

  const dni = '01472583'
  const envio = { dni, turno: 'MANANA', tipo: 'INGRESO', medio: 'DNI' }
  assert.equal((await admin.post('/asistencia/trabajadores', { nombre: 'Marcación con PIN', dni })).estado, 201)
  const marcar = (cookie: string) => navegador.pedir('POST', '/api/asistencia/marcas', envio, { cookie })
  assert.equal((await marcar(dispositivo)).estado, 401)
  const entrada = await navegador.pedir('POST', `${acceso}/entrar`, { pin }, { cookie: dispositivo })
  assert.equal(entrada.estado, 200, entrada.texto)
  assert.equal(entrada.datos.activa, true)
  const sesion = entrada.cabeceras.getSetCookie()[0].split(';')[0]
  const cookie = `${dispositivo}; ${sesion}`
  assert.equal((await marcar(cookie)).estado, 201)
  assert.equal((await navegador.pedir('POST', '/api/asistencia/marcas', envio, { cookie, origin: 'https://otro-sitio.example' })).estado, 403)
  for (const ruta of ['/api/auth/yo', '/api/asistencia/marcas', '/api/asistencia/trabajadores', '/api/asistencia/auditoria', '/api/admin/equipo']) {
    assert.equal((await navegador.pedir('GET', ruta, undefined, { cookie })).estado, 401, ruta)
  }
  assert.equal((await navegador.pedir('POST', '/api/asistencia/trabajadores', { nombre: 'Otro', dni: '01234568' }, { cookie })).estado, 401)
  assert.equal((await navegador.pedir('POST', `${acceso}/salir`, {}, { cookie })).estado, 200)
  assert.equal((await marcar(cookie)).estado, 401)
  assert.equal((await navegador.pedir('GET', acceso, undefined, { cookie })).datos.habilitado, true)

  const fallos = await Promise.all(Array.from({ length: 5 }, () => navegador.pedir('POST', `${acceso}/entrar`, { pin: '9999' }, { cookie: dispositivo })))
  assert.deepEqual(fallos.map((r) => r.estado).toSorted(), [401, 401, 401, 401, 429])
  assert.equal((await navegador.pedir('POST', `${acceso}/entrar`, { pin }, { cookie: dispositivo })).estado, 429)
  assert.equal((await admin.pedir('DELETE', `${acceso}/dispositivo`, undefined, { cookie: dispositivo })).estado, 200)
  assert.equal((await navegador.pedir('GET', acceso, undefined, { cookie: dispositivo })).datos.habilitado, false)
})

test('visor por sucursal, PIN, horario fijo, auditoría y revocación', async () => {
  const admin = await ingresar(app.url, 'ADMIN')
  const invitado = new Cliente(app.url)
  const base = '/asistencia'
  const personal = base + '/personal'
  const trabajador = { nombre: 'Persona QR', dni: '40129385', pin: '123456' }
  const general = (await admin.get(base + '/horario')).datos
  const horario = { ...general, MANANA: { ingreso: '09:30', salida: '14:00', activo: true }, TARDE: { ...general.TARDE, activo: false } }
  const creado = await admin.post(base + '/trabajadores', { ...trabajador, horario })
  assert.equal(creado.estado, 201)
  assert.ok(!creado.texto.includes('pinHash'))
  assert.equal((await invitado.put(base + '/horario', horario)).estado, 401)
  assert.equal((await admin.put(base + '/horario', { ...general, TARDE: general.MANANA })).estado, 400)
  assert.equal((await admin.put(base + '/horario', { ...general, MANANA: { ...general.MANANA, activo: false } })).estado, 200)
  const enlace = (await admin.post(base + '/visores/1')).datos
  const activacion = await invitado.post(personal + '/activar/1', enlace)
  assert.equal(activacion.estado, 200)
  assert.equal((await invitado.post(personal + '/activar/1', enlace)).estado, 403)
  const cookie = activacion.cabeceras.get('set-cookie')!.split(';')[0]
  const ver = (id: number) => invitado.pedir('GET', '/api' + personal + '/visor/' + id, undefined, { cookie })
  assert.equal((await ver(2)).estado, 403)
  const { codigos } = (await ver(1)).datos
  assert.equal(new Set(codigos).size, 5)
  const [codigo, futuro] = codigos
  assert.equal((await invitado.post(personal + '/opciones', { codigo })).estado, 401)
  assert.equal((await invitado.post(personal + '/entrar', { ...trabajador, pin: '000000' })).estado, 401)
  const acceso = await invitado.post(personal + '/entrar', trabajador)
  const perfil = acceso.cabeceras.get('set-cookie')!.split(';')[0]
  const post = (ruta: string, datos: object) => invitado.pedir('POST', '/api' + personal + ruta, datos, { cookie: perfil })
  assert.equal((await post('/opciones', { codigo: codigo.replace(/\.\d+\./, '.1000000000000.') })).estado, 410)
  assert.equal((await post('/opciones', { codigo: futuro })).estado, 410)
  const opciones = await post('/opciones', { codigo })
  assert.deepEqual(opciones.datos.pendientes.map((x: any) => x.hora), ['09:30', '14:00'])
  const cuerpo = { codigo, trabajadorId: creado.datos.id, turno: 'MANANA', tipo: 'INGRESO', sucursalId: 2 }
  assert.equal((await post('/marcar', { ...cuerpo, trabajadorId: 99999 })).estado, 403)
  assert.equal((await post('/marcar', { ...cuerpo, turno: 'TARDE' })).estado, 400)
  const resultado = await post('/marcar', cuerpo)
  assert.equal(resultado.estado, 200, resultado.texto)
  assert.equal((await post('/marcar', cuerpo)).datos.repetida, true)
  const auditoria = await admin.get(base + '/auditoria?fecha=' + resultado.datos.fecha)
  const marca = auditoria.datos.marcas.find((m: any) => m.id === resultado.datos.marca.id)
  assert.equal(marca.registradaPor, null)
  assert.notEqual(marca.sucursalQr, marca.sucursalMarcada)
  assert.equal(marca.horarioAplicado, '09:30 – 14:00')
  await admin.delete(base + '/visores/1')
  assert.equal((await post('/opciones', { codigo })).estado, 410)
  await post('/salir', {})
  assert.equal((await post('/opciones', { codigo })).estado, 401)
  await admin.put(base + '/horario', general)
})
