import assert from 'node:assert/strict'
import { it } from 'node:test'
import { Prisma } from '@prisma/client'
import type { Response } from 'express'
import { manejarErrores } from '../src/errores.js'

it('los errores de conexión y activación de Neon devuelven un 503 que permite reintentar', () => {
  const activando = 'The endpoint is taking longer than expected to become active. Please wait a moment and try again.'
  const fallos = [
    new Error('timeout exceeded when trying to connect'),
    new Error('Connection terminated due to connection timeout', { cause: new Error('Connection terminated unexpectedly') }),
    new Prisma.PrismaClientKnownRequestError(activando, {
      code: 'P2039',
      clientVersion: Prisma.prismaVersion.client,
      meta: { driverAdapterError: { cause: { kind: 'postgres', originalCode: 'XX000', originalMessage: activando } } },
    }),
  ]
  for (const error of fallos) {
    let estado = 0
    let mensaje = ''
    const respuesta = {
      status(codigo: number) { estado = codigo; return this },
      json(datos: { error: string }) { mensaje = datos.error; return this },
    }
    // El middleware solo escribe status y json para estas excepciones.
    manejarErrores(error, {} as Parameters<typeof manejarErrores>[1], respuesta as unknown as Response, () => assert.fail('No se manejó el error.'))
    assert.equal(estado, 503, error.message)
    assert.match(mensaje, /mismo envío/)
  }
})
