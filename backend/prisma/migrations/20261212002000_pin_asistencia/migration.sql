CREATE TABLE "DispositivoAsistencia" (
    "hash" TEXT NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "pinHash" TEXT NOT NULL,
    "fallos" INTEGER NOT NULL DEFAULT 0,
    "venceEn" TIMESTAMPTZ(3) NOT NULL,
    "sesionHash" TEXT,
    "sesionHasta" TIMESTAMPTZ(3),
    CONSTRAINT "DispositivoAsistencia_pkey" PRIMARY KEY ("hash")
);
CREATE INDEX "DispositivoAsistencia_usuarioId_idx" ON "DispositivoAsistencia"("usuarioId");
CREATE INDEX "DispositivoAsistencia_venceEn_idx" ON "DispositivoAsistencia"("venceEn");
ALTER TABLE "DispositivoAsistencia" ADD CONSTRAINT "DispositivoAsistencia_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
