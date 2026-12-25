CREATE TABLE "HorarioAsistencia" ("id" INTEGER PRIMARY KEY, "turnos" JSONB NOT NULL);
CREATE TABLE "VisorAsistencia" (
  "sucursalId" INTEGER PRIMARY KEY, "enlace" TEXT UNIQUE, "hasta" TIMESTAMPTZ(3), "dispositivo" TEXT UNIQUE
);
ALTER TABLE "TrabajadorAsistencia" ADD COLUMN "horario" JSONB, ADD COLUMN "pinHash" TEXT,
  ADD COLUMN "sesion" TEXT UNIQUE, ADD COLUMN "vence" TIMESTAMPTZ(3);
ALTER TABLE "MarcaAsistencia" ALTER COLUMN "registradaPorId" DROP NOT NULL,
  ADD COLUMN "horarioAplicado" TEXT, ADD COLUMN "sucursalQr" TEXT, ADD COLUMN "sucursalMarcada" TEXT;
