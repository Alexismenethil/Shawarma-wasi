ALTER TABLE "Pedido"
  ADD COLUMN "anuladoPorId" INTEGER REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "anuladoPorNombre" TEXT,
  ADD COLUMN "motivoAnulacion" TEXT,
  ADD COLUMN "nombreCobrador" TEXT;
CREATE INDEX "Pedido_anuladoEn_idx" ON "Pedido"("anuladoEn");
