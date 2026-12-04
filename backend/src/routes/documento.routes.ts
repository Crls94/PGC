import { Router } from "express";
import {
  listarDocumentos,
  obtenerDocumentoPorId,
  crearDocumento,
  actualizarDocumento,
  eliminarDocumento,
  obtenerHistorialVersiones,
  compararVersiones,
  restaurarVersion,
} from "../controllers/documento.controller.js";
import { authenticateToken } from "../middlewares/auth.middleware.js";

const router = Router();

// Todas las operaciones sobre documentos requieren sesión activa
router.use(authenticateToken);

// CRUD de documentos
router.get("/", listarDocumentos);
router.post("/", crearDocumento);
router.get("/:id", obtenerDocumentoPorId);
router.put("/:id", actualizarDocumento);
router.delete("/:id", eliminarDocumento);

// Versionado y trazabilidad (Git-like)
router.get("/:id/versiones", obtenerHistorialVersiones);
router.get("/:id/diff", compararVersiones);
// Sin filtro por rol aquí: restaurar depende del estado y de la autoría, y esa regla vive
// solo en services/permisos.ts (borradores, por su autor o ADMIN).
router.post("/:id/restaurar/:versionId", restaurarVersion);

export default router;
