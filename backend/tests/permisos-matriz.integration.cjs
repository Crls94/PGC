const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const jwt = require("jsonwebtoken");

// Matriz de permisos por rol, propiedad y estado del documento (services/permisos.ts),
// visibilidad y separación de funciones. Requiere `npm run build` previo.
//
// Un documento que el usuario no puede ver responde 404 (no revela borradores ajenos);
// uno visible pero sin permiso para la acción responde 403.
test("matriz de permisos de documentos y bloqueo de auto-revisión", async (t) => {
  const database = new URL(process.env.DATABASE_URL);
  assert.match(database.pathname, /^\/pgc_permissions_test_/,
    "Usar exclusivamente una base pgc_permissions_test_* migrada");
  const prisma = new PrismaClient();
  const secret = randomUUID();
  const port = "4004";
  const server = spawn(process.execPath, ["--require", "dotenv/config", "dist/index.js"], {
    cwd: process.cwd(), env: { ...process.env, PORT: port, JWT_SECRET: secret }, stdio: "pipe",
  });
  const userIds = [];
  t.after(async () => {
    server.kill();
    await prisma.propuestaCambio.deleteMany({ where: { autorId: { in: userIds } } });
    await prisma.documento.deleteMany({ where: { autorId: { in: userIds } } });
    await prisma.usuario.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });
  const base = `http://127.0.0.1:${port}/api`;
  async function request(path, method = "GET", body, user) {
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${user.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  let ready = false;
  for (let attempt = 0; attempt < 50 && !ready; attempt++) {
    try { ready = (await request("/health")).status === 200; } catch {}
    if (!ready) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, "La API debe arrancar");

  async function makeUser(rol) {
    const user = await prisma.usuario.create({ data: {
      nombre: `Prueba ${rol}`, email: `${randomUUID()}@example.test`, password: "sin-uso", rol,
    } });
    userIds.push(user.id);
    return { ...user, token: jwt.sign({ id: user.id }, secret) };
  }
  const autor = await makeUser("ANALISTA");
  const otroAnalista = await makeUser("ANALISTA");
  const revisor = await makeUser("REVISOR");
  const otroRevisor = await makeUser("REVISOR");
  const admin = await makeUser("ADMIN");

  async function makeDoc(estado, owner = autor) {
    return prisma.documento.create({
      data: {
        titulo: `Matriz ${estado}`, contenidoActual: "Original", estado, autorId: owner.id,
        versiones: { create: { numeroVersion: 1, contenido: "Original", mensajeCambio: "Inicial", autorId: owner.id } },
      },
      include: { versiones: true },
    });
  }
  async function assertUnchanged(doc, label) {
    const saved = await prisma.documento.findUniqueOrThrow({ where: { id: doc.id } });
    assert.equal(saved.contenidoActual, "Original", label);
    assert.equal(saved.estado, doc.estado, label);
    assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 1, label);
    assert.equal(await prisma.cambioEstado.count({ where: { documentoId: doc.id } }), 0, label);
  }

  await t.test("editar contenido directamente: solo borradores, por su autor o ADMIN", async () => {
    const estados = ["BORRADOR", "EN_REVISION", "PUBLICADO", "OBSOLETO"];
    const esperado = {
      autor: { BORRADOR: 200, EN_REVISION: 403, PUBLICADO: 403, OBSOLETO: 403 },
      otroAnalista: { BORRADOR: 404, EN_REVISION: 404, PUBLICADO: 403, OBSOLETO: 403 },
      revisor: { BORRADOR: 404, EN_REVISION: 403, PUBLICADO: 403, OBSOLETO: 403 },
      admin: { BORRADOR: 200, EN_REVISION: 403, PUBLICADO: 403, OBSOLETO: 403 },
    };
    const actores = { autor, otroAnalista, revisor, admin };
    for (const [nombre, actor] of Object.entries(actores)) {
      for (const estado of estados) {
        const doc = await makeDoc(estado);
        const label = `${nombre} edita ${estado}`;
        const result = await request(`/documentos/${doc.id}`, "PUT", { contenido: "Editado", versionEsperada: 1 }, actor);
        assert.equal(result.status, esperado[nombre][estado], label);
        if (result.status !== 200) await assertUnchanged(doc, label);
        else assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 2, label);
      }
    }
  });

  await t.test("cambiar estado: transiciones permitidas y registro aparte de las versiones", async () => {
    const casos = [
      // [actor, desde, hacia, estado HTTP, dueño del documento]
      [autor, "BORRADOR", "EN_REVISION", 200],
      [autor, "BORRADOR", "PUBLICADO", 403],
      [autor, "BORRADOR", "OBSOLETO", 403],
      [autor, "EN_REVISION", "BORRADOR", 200],
      [autor, "EN_REVISION", "PUBLICADO", 403],
      [otroAnalista, "EN_REVISION", "OBSOLETO", 404],
      [otroAnalista, "OBSOLETO", "BORRADOR", 403],
      [revisor, "BORRADOR", "EN_REVISION", 404],
      [revisor, "EN_REVISION", "PUBLICADO", 200],
      [revisor, "EN_REVISION", "BORRADOR", 200],
      [revisor, "PUBLICADO", "OBSOLETO", 200],
      [revisor, "OBSOLETO", "PUBLICADO", 200],
      [revisor, "EN_REVISION", "PUBLICADO", 403, revisor],
      [revisor, "OBSOLETO", "PUBLICADO", 403, revisor],
      [otroRevisor, "OBSOLETO", "PUBLICADO", 200, revisor],
      [admin, "BORRADOR", "PUBLICADO", 403],
      [admin, "EN_REVISION", "PUBLICADO", 403, admin],
    ];
    for (const [actor, desde, hacia, status, owner = autor] of casos) {
      const doc = await makeDoc(desde, owner);
      const label = `${actor.rol}${actor === owner ? " (dueño)" : ""} ${desde} → ${hacia}`;
      const result = await request(`/documentos/${doc.id}`, "PUT", { estado: hacia, mensajeCambio: "Motivo", versionEsperada: 1 }, actor);
      assert.equal(result.status, status, label);
      if (status !== 200) { await assertUnchanged(doc, label); continue; }
      assert.equal(result.body.documento.estado, hacia, label);
      assert.equal(result.body.version, null, `${label}: un cambio de estado no crea versión de contenido`);
      assert.equal(result.body.cambioEstado.desde, desde, label);
      assert.equal(result.body.cambioEstado.hacia, hacia, label);
      assert.equal(result.body.cambioEstado.motivo, "Motivo", label);
      assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 1, label);
      assert.equal(await prisma.cambioEstado.count({ where: { documentoId: doc.id } }), 1, label);
    }
  });

  await t.test("eliminar", async () => {
    const casos = [
      [autor, "PUBLICADO", 403], [autor, "EN_REVISION", 403], [autor, "BORRADOR", 200],
      [otroAnalista, "BORRADOR", 404], [revisor, "PUBLICADO", 403], [admin, "PUBLICADO", 200],
    ];
    for (const [actor, estado, status] of casos) {
      const doc = await makeDoc(estado);
      const label = `${actor.rol} elimina ${estado}`;
      assert.equal((await request(`/documentos/${doc.id}`, "DELETE", undefined, actor)).status, status, label);
      if (status !== 200) await assertUnchanged(doc, label);
      else {
        assert.equal(await prisma.documento.count({ where: { id: doc.id } }), 0, label);
        assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 0, label);
      }
    }
  });

  await t.test("restaurar: solo borradores, por su autor o ADMIN", async () => {
    const path = (doc) => `/documentos/${doc.id}/restaurar/${doc.versiones[0].id}`;
    const casos = [
      [autor, "BORRADOR", 200], [admin, "BORRADOR", 200], [revisor, "BORRADOR", 404],
      [autor, "PUBLICADO", 403], [revisor, "PUBLICADO", 403], [admin, "PUBLICADO", 403],
      [revisor, "EN_REVISION", 403], [revisor, "OBSOLETO", 403],
    ];
    for (const [actor, estado, status] of casos) {
      const doc = await makeDoc(estado);
      const label = `${actor.rol} restaura ${estado}`;
      assert.equal((await request(path(doc), "POST", { versionEsperada: 1 }, actor)).status, status, label);
      if (status !== 200) await assertUnchanged(doc, label);
      else assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 2, label);
    }
  });

  await t.test("permisos expuestos en el detalle", async () => {
    const permisos = async (doc, actor) => (await request(`/documentos/${doc.id}`, "GET", undefined, actor)).body.documento?.permisos;
    const borrador = await makeDoc("BORRADOR");
    assert.deepEqual(await permisos(borrador, autor),
      { editar: true, eliminar: true, restaurar: true, proponer: false, estadosPermitidos: ["EN_REVISION"] });
    assert.equal((await request(`/documentos/${borrador.id}`, "GET", undefined, otroAnalista)).status, 404);
    const publicado = await makeDoc("PUBLICADO");
    assert.deepEqual(await permisos(publicado, otroAnalista),
      { editar: false, eliminar: false, restaurar: false, proponer: true, estadosPermitidos: [] });
    assert.deepEqual(await permisos(publicado, revisor),
      { editar: false, eliminar: false, restaurar: false, proponer: true, estadosPermitidos: ["OBSOLETO"] });
    const obsoletoPropio = await makeDoc("OBSOLETO", revisor);
    assert.deepEqual((await permisos(obsoletoPropio, revisor)).estadosPermitidos, []);
    assert.deepEqual((await permisos(obsoletoPropio, otroRevisor)).estadosPermitidos, ["PUBLICADO"]);
  });

  await t.test("crear ignora el estado enviado: todo documento nace como borrador", async () => {
    for (const estado of ["PUBLICADO", "INVENTADO"]) {
      const result = await request("/documentos", "POST", { titulo: "X", contenido: "Y", estado }, revisor);
      assert.equal(result.status, 201, estado);
      assert.equal(result.body.documento.estado, "BORRADOR", estado);
    }
  });

  await t.test("las propuestas solo se hacen y aprueban sobre documentos publicados", async () => {
    const proponer = (doc, actor) => request("/propuestas", "POST", {
      documentoId: doc.id, contenidoPropuesto: "Propuesto", mensaje: "Motivo", versionBase: 1,
    }, actor);
    assert.equal((await proponer(await makeDoc("BORRADOR"), autor)).status, 409);
    assert.equal((await proponer(await makeDoc("OBSOLETO"), otroAnalista)).status, 409);
    assert.equal((await proponer(await makeDoc("EN_REVISION"), otroAnalista)).status, 404);
    // Una propuesta pendiente no se aprueba si el documento dejó de estar publicado.
    const doc = await makeDoc("PUBLICADO");
    const created = await proponer(doc, otroAnalista);
    assert.equal(created.status, 201);
    assert.equal((await request(`/documentos/${doc.id}`, "PUT", { estado: "OBSOLETO" }, revisor)).status, 200);
    assert.equal((await request(`/propuestas/${created.body.propuesta.id}/aprobar`, "PUT", {}, otroRevisor)).status, 409);
    assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 1);
  });

  await t.test("nadie decide sobre su propia propuesta", async () => {
    for (const [proponente, decisor] of [[revisor, otroRevisor], [admin, revisor]]) {
      const doc = await makeDoc("PUBLICADO", otroAnalista);
      const created = await request("/propuestas", "POST", {
        documentoId: doc.id, contenidoPropuesto: "Propio", mensaje: "Auto-revisión", versionBase: 1,
      }, proponente);
      assert.equal(created.status, 201);
      const id = created.body.propuesta.id;
      for (const action of ["aprobar", "rechazar", "devolver"]) {
        const result = await request(`/propuestas/${id}/${action}`, "PUT", { comentarioRevision: "Propio" }, proponente);
        assert.equal(result.status, 403, `${proponente.rol} ${action} su propuesta`);
      }
      const pending = await prisma.propuestaCambio.findUniqueOrThrow({ where: { id } });
      assert.equal(pending.estado, "PENDIENTE");
      assert.equal(pending.revisorId, null);
      assert.equal(await prisma.version.count({ where: { documentoId: doc.id } }), 1);
      const approved = await request(`/propuestas/${id}/aprobar`, "PUT", {}, decisor);
      assert.equal(approved.status, 200, "Otro revisor sí puede decidir");
      assert.equal(approved.body.propuesta.revisorId, decisor.id);
    }
  });
});
