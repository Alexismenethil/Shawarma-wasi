CREATE TYPE "TurnoAsistencia" AS ENUM ('MANANA', 'TARDE');
CREATE TYPE "TipoMarcaAsistencia" AS ENUM ('INGRESO', 'SALIDA');
CREATE TYPE "MedioAsistencia" AS ENUM ('DNI', 'QR', 'BARRAS');

CREATE TABLE "TrabajadorAsistencia" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "dni" CHAR(8) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "TrabajadorAsistencia_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MarcaAsistencia" (
    "id" SERIAL NOT NULL,
    "trabajadorId" INTEGER NOT NULL,
    "registradaPorId" INTEGER NOT NULL,
    "nombreMarcado" TEXT NOT NULL,
    "dniMarcado" CHAR(8) NOT NULL,
    "fecha" DATE NOT NULL,
    "turno" "TurnoAsistencia" NOT NULL,
    "tipo" "TipoMarcaAsistencia" NOT NULL,
    "medio" "MedioAsistencia" NOT NULL,
    "horaAsistencia" TIMESTAMPTZ(3) NOT NULL,
    "horaExacta" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarcaAsistencia_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TrabajadorAsistencia_dni_key" ON "TrabajadorAsistencia"("dni");
CREATE UNIQUE INDEX "MarcaAsistencia_fecha_trabajadorId_turno_tipo_key" ON "MarcaAsistencia"("fecha", "trabajadorId", "turno", "tipo");

ALTER TABLE "MarcaAsistencia" ADD CONSTRAINT "MarcaAsistencia_trabajadorId_fkey" FOREIGN KEY ("trabajadorId") REFERENCES "TrabajadorAsistencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MarcaAsistencia" ADD CONSTRAINT "MarcaAsistencia_registradaPorId_fkey" FOREIGN KEY ("registradaPorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
