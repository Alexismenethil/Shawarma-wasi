import { horarioInicial, type Horario, type MedioAsistencia, type TipoMarcaAsistencia, type TurnoAsistencia } from '@wasi/shared'
import { Prisma } from '@prisma/client'
import { cifrar } from './auth.js'
import { pinConSecreto } from './acceso-asistencia.js'
import { prisma } from '../db.js'
import { ErrorNegocio } from '../errores.js'
import { diaEnLima, sumarDias, validarFecha } from '../fechas.js'

const marcaVisible = {
  id: true,
  trabajadorId: true,
  nombreMarcado: true,
  turno: true,
  tipo: true,
  horaAsistencia: true,
} as const

const fechaDb = (fecha: string) => new Date(`${fecha}T00:00:00Z`)

export function fechaAsistencia(fecha: string) {
  const dia = fechaDb(validarFecha(fecha))
  if (dia.toISOString().slice(0, 10) !== fecha) throw new ErrorNegocio('La fecha seleccionada no existe.')
  return dia
}

export function horarioDeMarca(horaExacta: Date, turno: TurnoAsistencia, tipo: TipoMarcaAsistencia, horario = horarioInicial) {
  let fecha = diaEnLima(horaExacta)
  const { ingreso, salida } = horario[turno]
  // La salida de tarde hasta antes del primer turno pertenece al día anterior.
  if (turno === 'TARDE' && tipo === 'SALIDA' && horaExacta < new Date(`${fecha}T${horario.MANANA.ingreso}:00-05:00`)) {
    fecha = sumarDias(fecha, -1)
  }
  const horaProgramada = new Date(`${fecha}T${tipo === 'INGRESO' ? ingreso : salida}:00-05:00`)
  const ajustar = tipo === 'INGRESO' ? horaExacta < horaProgramada : horaExacta > horaProgramada
  return { fecha, horaAsistencia: ajustar ? horaProgramada : horaExacta }
}


export async function general(): Promise<Horario> {
  const config = await prisma.horarioAsistencia.findUnique({ where: { id: 1 } })
  return config ? config.turnos as Horario : horarioInicial
}

const campos = { id: true, nombre: true, dni: true, activo: true, horario: true, pinHash: true } as const
function visible({ pinHash, ...datos }: Prisma.TrabajadorAsistenciaGetPayload<{ select: typeof campos }>) {
  return { ...datos, tienePin: !!pinHash }
}

export async function listarTrabajadores() {
  const filas = await prisma.trabajadorAsistencia.findMany({ select: campos, orderBy: [{ activo: 'desc' }, { nombre: 'asc' }, { id: 'asc' }] })
  return filas.map(visible)
}

type DatosTrabajador = { nombre: string; dni: string; activo?: boolean; horario?: Horario | null; pin?: string | null }

export async function guardarTrabajador({ horario, pin, ...datos }: DatosTrabajador, id?: number) {
  const anterior = id ? await prisma.trabajadorAsistencia.findUniqueOrThrow({ where: { id }, select: { dni: true } }) : null
  const otroDni = anterior && anterior.dni !== datos.dni
  const data = {
    ...datos, horario: horario === null ? Prisma.DbNull : horario,
    ...(pin !== undefined || otroDni ? { pinHash: pin ? cifrar(pinConSecreto(pin)) : null } : {}),
    ...(pin !== undefined || otroDni || datos.activo === false ? { sesion: null, vence: null } : {}),
  }
  return visible(id === undefined
    ? await prisma.trabajadorAsistencia.create({ data, select: campos })
    : await prisma.trabajadorAsistencia.update({ where: { id }, data, select: campos }))
}

export async function perfilDni(dni: string) {
  const p = await prisma.trabajadorAsistencia.findUnique({ where: { dni, activo: true }, select: { nombre: true, horario: true } })
  if (!p) throw new ErrorNegocio('No hay un trabajador activo con ese DNI.', 404)
  return { nombre: p.nombre, horario: p.horario ?? await general() }
}

export function listarMarcas(fecha: string) {
  return prisma.marcaAsistencia.findMany({
    where: { fecha: fechaAsistencia(fecha) },
    select: marcaVisible,
    orderBy: { horaAsistencia: 'asc' },
  })
}

export async function listarAuditoria(fecha: string, despues?: number) {
  const limite = 50
  const marcas = await prisma.marcaAsistencia.findMany({
    take: limite + 1,
    ...(despues && { cursor: { id: despues }, skip: 1 }),
    where: { fecha: fechaAsistencia(fecha) },
    select: {
      ...marcaVisible,
      dniMarcado: true,
      horaExacta: true,
      medio: true, horarioAplicado: true, sucursalQr: true, sucursalMarcada: true,
      registradaPor: { select: { id: true, nombre: true } },
    },
    orderBy: [{ horaExacta: 'desc' }, { id: 'desc' }],
  })
  return { marcas: marcas.slice(0, limite), siguiente: marcas.length > limite ? marcas[limite - 1].id : null }
}

export async function registrarMarca(
  { dni, turno, tipo, medio }: { dni: string; turno: TurnoAsistencia; tipo: TipoMarcaAsistencia; medio: MedioAsistencia },
  registradaPorId: number | null,
  personal?: { sesion: string; sucursalQr: string; sucursalMarcada: string },
) {
  const horaExacta = new Date()
  const trabajador = await prisma.trabajadorAsistencia.findUnique({ where: { dni, ...(personal && { sesion: personal.sesion, vence: { gt: horaExacta } }) }, select: { id: true, activo: true, nombre: true, horario: true } })
  if (!trabajador?.activo) throw new ErrorNegocio('No hay un trabajador activo con ese DNI.', 404)
  const horario = (trabajador.horario as Horario | null) ?? await general()
  const tramo = horario[turno]
  if (!tramo.activo) throw new ErrorNegocio('El turno está desactivado para este trabajador.')
  const { fecha, horaAsistencia } = horarioDeMarca(horaExacta, turno, tipo, horario)
  const llave = { fecha: fechaDb(fecha), trabajadorId: trabajador.id, turno, tipo }
  // Solo una marca repetida necesita leer el registro anterior.
  const [insertada] = await prisma.marcaAsistencia.createManyAndReturn({
    data: {
      horarioAplicado: tramo.ingreso + ' – ' + tramo.salida,
      sucursalQr: personal?.sucursalQr, sucursalMarcada: personal?.sucursalMarcada,
      ...llave, medio, horaExacta, horaAsistencia, registradaPorId, nombreMarcado: trabajador.nombre, dniMarcado: dni,
    },
    skipDuplicates: true,
    select: marcaVisible,
  })
  const marca = insertada ?? await prisma.marcaAsistencia.findUniqueOrThrow({
    where: { fecha_trabajadorId_turno_tipo: llave },
    select: marcaVisible,
  })
  return { fecha, repetida: !insertada, marca }
}
