import { HORARIOS_ASISTENCIA, type MedioAsistencia, type TipoMarcaAsistencia, type TurnoAsistencia } from '@wasi/shared'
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

export function horarioDeMarca(horaExacta: Date, turno: TurnoAsistencia, tipo: TipoMarcaAsistencia) {
  let fecha = diaEnLima(horaExacta)
  const { ingreso, salida } = HORARIOS_ASISTENCIA[turno]
  // La salida de tarde hasta antes del primer turno pertenece al día anterior.
  if (turno === 'TARDE' && tipo === 'SALIDA' && horaExacta < new Date(`${fecha}T${HORARIOS_ASISTENCIA.MANANA.ingreso}:00-05:00`)) {
    fecha = sumarDias(fecha, -1)
  }
  const horaProgramada = new Date(`${fecha}T${tipo === 'INGRESO' ? ingreso : salida}:00-05:00`)
  const ajustar = tipo === 'INGRESO' ? horaExacta < horaProgramada : horaExacta > horaProgramada
  return { fecha, horaAsistencia: ajustar ? horaProgramada : horaExacta }
}

export function listarTrabajadores() {
  return prisma.trabajadorAsistencia.findMany({ orderBy: [{ activo: 'desc' }, { nombre: 'asc' }, { id: 'asc' }] })
}

type DatosTrabajador = { nombre: string; dni: string; activo?: boolean }

export function guardarTrabajador(datos: DatosTrabajador, id?: number) {
  return id === undefined
    ? prisma.trabajadorAsistencia.create({ data: datos })
    : prisma.trabajadorAsistencia.update({ where: { id }, data: datos })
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
      medio: true,
      registradaPor: { select: { id: true, nombre: true } },
    },
    orderBy: [{ horaExacta: 'desc' }, { id: 'desc' }],
  })
  return { marcas: marcas.slice(0, limite), siguiente: marcas.length > limite ? marcas[limite - 1].id : null }
}

export async function registrarMarca(
  { dni, turno, tipo, medio }: { dni: string; turno: TurnoAsistencia; tipo: TipoMarcaAsistencia; medio: MedioAsistencia },
  registradaPorId: number,
) {
  const horaExacta = new Date()
  const trabajador = await prisma.trabajadorAsistencia.findUnique({ where: { dni }, select: { id: true, activo: true, nombre: true } })
  if (!trabajador?.activo) throw new ErrorNegocio('No hay un trabajador activo con ese DNI.', 404)
  const { fecha, horaAsistencia } = horarioDeMarca(horaExacta, turno, tipo)
  const llave = { fecha: fechaDb(fecha), trabajadorId: trabajador.id, turno, tipo }
  // Solo una marca repetida necesita leer el registro anterior.
  const [insertada] = await prisma.marcaAsistencia.createManyAndReturn({
    data: {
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
