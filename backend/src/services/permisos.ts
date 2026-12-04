import { EstadoDocumento, Prisma, Rol } from "@prisma/client";

// Reglas únicas del flujo documental. Los controladores y la respuesta `permisos`
// que consume el frontend se basan en estas funciones.
//
//   BORRADOR ──enviar──▶ EN_REVISION ──publicar──▶ PUBLICADO ──retirar──▶ OBSOLETO
//      ▲                     │                         ▲                     │
//      └──retirar/devolver───┘                         └─────reactivar───────┘
//
// - Un borrador es el espacio de trabajo de su autor: solo él (o ADMIN) lo ve y lo edita.
// - En revisión el contenido queda congelado.
// - Nadie publica su propio documento (separación de funciones).
// - Un documento publicado solo cambia mediante propuestas aprobadas.
// - Obsoleto es de solo lectura.

type Actor = { id: string; rol: Rol };
type DocumentoBase = { autorId: string; estado: EstadoDocumento };

export interface PermisosDocumento {
  editar: boolean;
  eliminar: boolean;
  restaurar: boolean;
  proponer: boolean;
  estadosPermitidos: EstadoDocumento[];
}

const { BORRADOR, EN_REVISION, PUBLICADO, OBSOLETO } = EstadoDocumento;
const esAdmin = (user: Actor) => user.rol === Rol.ADMIN;
const esRevisor = (user: Actor) => user.rol === Rol.REVISOR || esAdmin(user);
const esPropio = (doc: DocumentoBase, user: Actor) => doc.autorId === user.id;

export function puedeVer(doc: DocumentoBase, user: Actor): boolean {
  if (esAdmin(user) || esPropio(doc, user)) return true;
  if (doc.estado === BORRADOR) return false;
  return user.rol === Rol.REVISOR || doc.estado !== EN_REVISION;
}

/** Filtro equivalente a `puedeVer` para consultas de listado. */
export function filtroVisibles(user: Actor): Prisma.DocumentoWhereInput {
  if (esAdmin(user)) return {};
  const visibles = user.rol === Rol.REVISOR ? [EN_REVISION, PUBLICADO, OBSOLETO] : [PUBLICADO, OBSOLETO];
  return { OR: [{ autorId: user.id }, { estado: { in: visibles } }] };
}

/** Editar contenido o título directamente: solo borradores, por su autor o ADMIN. */
export function puedeEditar(doc: DocumentoBase, user: Actor): boolean {
  return doc.estado === BORRADOR && (esPropio(doc, user) || esAdmin(user));
}

/** Estados destino a los que el usuario puede mover el documento. */
export function estadosPermitidos(doc: DocumentoBase, user: Actor): EstadoDocumento[] {
  const propio = esPropio(doc, user);
  switch (doc.estado) {
    case BORRADOR: return propio || esAdmin(user) ? [EN_REVISION] : [];
    case EN_REVISION: {
      const destinos: EstadoDocumento[] = [];
      if (esRevisor(user) && !propio) destinos.push(PUBLICADO);
      if (propio || esRevisor(user)) destinos.push(BORRADOR);
      return destinos;
    }
    case PUBLICADO: return esRevisor(user) ? [OBSOLETO] : [];
    // Reactivar equivale a volver a publicar: tampoco sobre un documento propio.
    case OBSOLETO: return esRevisor(user) && !propio ? [PUBLICADO] : [];
  }
}

/** Solo ADMIN borra documentos fuera de BORRADOR; el resto, solo sus propios borradores. */
export function puedeEliminar(doc: DocumentoBase, user: Actor): boolean {
  return esAdmin(user) || (esPropio(doc, user) && doc.estado === BORRADOR);
}

/**
 * Restaurar una versión anterior es una edición: solo en borradores, por su autor o ADMIN.
 * Volver atrás un documento publicado requiere una propuesta revisada por otra persona.
 */
export function puedeRestaurar(doc: DocumentoBase, user: Actor): boolean {
  return puedeEditar(doc, user);
}

/** Las propuestas solo se hacen sobre documentos publicados. */
export function puedeProponer(doc: DocumentoBase, user: Actor): boolean {
  return doc.estado === PUBLICADO && puedeVer(doc, user);
}

export function permisosDocumento(doc: DocumentoBase, user: Actor): PermisosDocumento {
  return {
    editar: puedeEditar(doc, user),
    eliminar: puedeEliminar(doc, user),
    restaurar: puedeRestaurar(doc, user),
    proponer: puedeProponer(doc, user),
    estadosPermitidos: estadosPermitidos(doc, user),
  };
}
