const { test } = require("node:test");
const assert = require("node:assert/strict");
const { iniciarApiAislada } = require("./helpers/api-aislada.cjs");

// Ciclo de revisión sobre un documento publicado: aprobar, rechazar, devolver con
// observación, corregir y reenviar (con confirmación de nueva base) y propuestas sin base.
// Requiere `npm run build` y DATABASE_URL hacia una base pgc_permissions_test_* migrada.
test("revisión colaborativa: decisiones, devolución y reenvío con nueva base", async (t) => {
  const { request, makeUser, makeDoc, estadoDoc, prisma } = await iniciarApiAislada(t, { port: 4006 });
  const autor = await makeUser("ANALISTA");
  const otroAnalista = await makeUser("ANALISTA");
  const revisor = await makeUser("REVISOR");
  const admin = await makeUser("ADMIN");
  const doc = await makeDoc("PUBLICADO", autor, "v1");
  async function proponer(contenido, versionBase, actor = autor) {
    const created = await request("/propuestas", "POST", { documentoId: doc.id, contenidoPropuesto: contenido, mensaje: "Motivo", versionBase }, actor);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    return `/propuestas/${created.body.propuesta.id}`;
  }

  // Aprobación directa: el analista no decide; el revisor sí.
  let prop = await proponer("aprobado directo", 1);
  assert.equal((await request(`${prop}/aprobar`, "PUT", {}, autor)).status, 403);
  assert.equal((await request(`${prop}/aprobar`, "PUT", {}, revisor)).status, 200);
  let estable = await estadoDoc(doc.id);
  assert.deepEqual(estable, { contenido: "aprobado directo", estado: "PUBLICADO", versiones: 2 });

  // Rechazo: documento e historial intactos.
  prop = await proponer("rechazo", 2);
  assert.equal((await request(`${prop}/rechazar`, "PUT", {}, revisor)).status, 200);
  assert.deepEqual(await estadoDoc(doc.id), estable);

  // Devolución: observación obligatoria, solo revisores; la devuelta no se aprueba.
  prop = await proponer("por corregir", 2);
  assert.equal((await request(`${prop}/devolver`, "PUT", { comentarioRevision: "Observación" }, autor)).status, 403);
  assert.equal((await request(`${prop}/devolver`, "PUT", { comentarioRevision: " " }, revisor)).status, 400);
  assert.equal((await request(`${prop}/devolver`, "PUT", { comentarioRevision: "Aclarar pasos" }, revisor)).status, 200);
  assert.deepEqual(await estadoDoc(doc.id), estable);
  assert.equal((await request(`${prop}/aprobar`, "PUT", {}, revisor)).status, 409);

  // Corrección: solo el autor reenvía, una sola vez; después la aprueba otro (ADMIN).
  const correccion = { contenidoPropuesto: "corregido", mensaje: "Motivo corregido", versionBase: 2, baseRevisada: false };
  assert.equal((await request(`${prop}/reenviar`, "PUT", correccion, revisor)).status, 403);
  assert.equal((await request(`${prop}/reenviar`, "PUT", correccion, autor)).status, 200);
  assert.deepEqual(await estadoDoc(doc.id), estable);
  assert.equal((await request(`${prop}/reenviar`, "PUT", correccion, autor)).status, 409);
  assert.equal((await request(`${prop}/aprobar`, "PUT", {}, admin)).status, 200);
  estable = await estadoDoc(doc.id);
  assert.deepEqual(estable, { contenido: "corregido", estado: "PUBLICADO", versiones: 3 });

  // Reenvío tras un cambio del documento: exige la base vigente y confirmar que se revisó.
  prop = await proponer("base anterior", 3);
  assert.equal((await request(`${prop}/devolver`, "PUT", { comentarioRevision: "Revisar nueva base" }, admin)).status, 200);
  const otra = await proponer("vigente nuevo", 3, otroAnalista);
  assert.equal((await request(`${otra}/aprobar`, "PUT", {}, revisor)).status, 200);
  estable = await estadoDoc(doc.id);
  assert.equal(estable.versiones, 4);
  assert.equal((await request(`${prop}/reenviar`, "PUT", { ...correccion, versionBase: 3, baseRevisada: true }, autor)).status, 409);
  assert.equal((await request(`${prop}/reenviar`, "PUT", { ...correccion, versionBase: 4 }, autor)).status, 400);
  const reenviada = await request(`${prop}/reenviar`, "PUT", { ...correccion, versionBase: 4, baseRevisada: true }, autor);
  assert.equal(reenviada.status, 200);
  assert.equal(reenviada.body.propuesta.comentarioRevision, "Revisar nueva base", "Se conserva la observación");
  assert.deepEqual(await estadoDoc(doc.id), estable);
  assert.equal((await request(`${prop}/aprobar`, "PUT", {}, revisor)).status, 200);
  assert.equal((await estadoDoc(doc.id)).versiones, 5);

  // Propuestas anteriores a version_base: no se aprueban, sí se rechazan.
  const legacy = await prisma.propuestaCambio.create({ data: {
    documentoId: doc.id, autorId: autor.id, contenidoPropuesto: "legacy", mensaje: "sin base", versionBase: null,
  } });
  assert.equal((await request(`/propuestas/${legacy.id}/aprobar`, "PUT", {}, admin)).status, 409);
  assert.equal((await request(`/propuestas/${legacy.id}/rechazar`, "PUT", {}, revisor)).status, 200);
  assert.equal((await estadoDoc(doc.id)).versiones, 5);
});
