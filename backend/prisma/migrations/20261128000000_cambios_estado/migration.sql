-- CreateTable
CREATE TABLE "cambios_estado" (
    "id" TEXT NOT NULL,
    "documento_id" TEXT NOT NULL,
    "desde" "EstadoDocumento" NOT NULL,
    "hacia" "EstadoDocumento" NOT NULL,
    "motivo" TEXT,
    "autor_id" TEXT NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cambios_estado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cambios_estado_documento_id_creado_en_idx" ON "cambios_estado"("documento_id", "creado_en");

-- AddForeignKey
ALTER TABLE "cambios_estado" ADD CONSTRAINT "cambios_estado_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_estado" ADD CONSTRAINT "cambios_estado_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
