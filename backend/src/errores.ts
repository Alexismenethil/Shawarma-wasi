import type { ErrorRequestHandler, RequestHandler } from 'express'
import { Prisma } from '@prisma/client'
import { ZodError } from 'zod'

/** Un error que se le puede mostrar tal cual a quien está en el local. */
export class ErrorNegocio extends Error {
  constructor(
    message: string,
    public estado = 400,
  ) {
    super(message)
  }
}

export const noEncontrado: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'No existe esa ruta.' })
}

const SQL_TEMPORAL = /^(08[A-Z0-9]{3}|53300|57P0[1-3]|55P03|57014|40001|40P01)$/
const RED_TEMPORAL = ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN']
const ERROR_DEL_POOL = /^(timeout exceeded when trying to connect|Connection terminated due to connection timeout|Connection terminated unexpectedly)$/

function conexionTemporal(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const codigo = (error as Error & { code?: string }).code ?? ''
  if (RED_TEMPORAL.includes(codigo) || SQL_TEMPORAL.test(codigo) || ERROR_DEL_POOL.test(error.message)) return true
  if (error instanceof Prisma.PrismaClientInitializationError) return true
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028', 'P2034'].includes(error.code)) return true
    const meta = error.meta as {
      code?: string
      driverAdapterError?: { cause?: { originalCode?: string; code?: string; originalMessage?: string; message?: string } }
    } | undefined
    const causa = meta?.driverAdapterError?.cause
    const codigoSql = causa?.originalCode ?? causa?.code ?? meta?.code ?? ''
    if (SQL_TEMPORAL.test(codigoSql)) return true
    // Neon puede devolver un error interno de Postgres mientras activa el compute.
    const mensaje = causa?.originalMessage ?? causa?.message ?? error.message
    if (error.code === 'P2039' && codigoSql === 'XX000' && mensaje.includes('The endpoint is taking longer than expected to become active')) return true
  }
  return !!error.cause && error.cause !== error && conexionTemporal(error.cause)
}

export const manejarErrores: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ErrorNegocio) {
    res.status(error.estado).json({ error: error.message })
    return
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: 'Datos incompletos o inválidos.', detalle: error.issues })
    return
  }
  if (conexionTemporal(error)) {
    res.status(503).json({ error: 'El servidor está recuperando la conexión. Vuelve a intentar con el mismo envío.' })
    return
  }
  // Dos pantallas a la vez: alguien edita o reordena lo que otro acaba de borrar.
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') return void res.status(404).json({ error: 'Eso ya no existe: recarga la pantalla.' })
    if (error.code === 'P2002') return void res.status(409).json({ error: 'Ya existe un registro con ese dato.' })
    if (error.code === 'P2003') return void res.status(409).json({ error: 'Está en uso y no se puede borrar.' })
  }
  // JSON mal formado, cuerpo demasiado grande… (los errores del propio Express traen su estado).
  const estado = (error as { status?: number }).status
  if (typeof estado === 'number' && estado >= 400 && estado < 500) {
    res.status(estado).json({ error: estado === 413 ? 'Lo enviado es demasiado grande.' : 'La petición no es válida.' })
    return
  }
  console.error(error)
  res.status(500).json({ error: 'Algo falló en el servidor. Vuelve a intentar.' })
}
