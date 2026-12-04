const { test } = require("node:test");
const assert = require("node:assert/strict");
const { iniciarApiAislada } = require("./helpers/api-aislada.cjs");

// Operaciones simultáneas sobre el mismo documento: exactamente una gana (200) y la
// otra recibe 409, sin versiones duplicadas ni contenido mezclado.
// Requiere `npm run build` y DATABASE_URL hacia una base pgc_permissions_test_* migrada.
test("carreras de edición, restauración y decisiones sobre propuestas", async (t) => {
  const { request, makeUser, makeDoc, estadoDoc, prisma } = await iniciarApiAislada(t, { port: 4005 });
  const autor = await makeUser("ANALISTA");
  const otroAnalista = await makeUser("ANALISTA");
  const revisor = await makeUser("REVISOR");
  const estados = (responses) => responses.map((r) => r.status).sort();

  await t.test("validaciones previas", async () => {
    assert.equal((await request("/auth/me", "GET", undefined, "token-invalido")).status, 401);
    const doc = await makeDoc("BORRADOR", autor);
    assert.equal((await request(`/documentos/${doc.id}`, "PUT", { contenido: "x", versionEsperada: "1" }, autor)).status, 400);
    assert.deepEqual(await estadoDoc(doc.id), { contenido: "Original", estado: "BORRADOR", versiones: 1 });
  });

  await t.test("edición contra edición en un borrador", async () => {
    const doc = await makeDoc("BORRADOR", autor);
    const path = `/documentos/${doc.id}`;
    const responses = await Promise.all(["primero", "segundo"].map((contenido) =>
      request(path, "PUT", { contenido, versionEsperada: 1 }, autor)));
    assert.deepEqual(estados(responses), [200, 409], JSON.stringify(responses));
    const ganador = responses.find((r) => r.status === 200).body.documento.contenidoActual;
    assert.deepEqual(await estadoDoc(doc.id), { contenido: ganador, estado: "BORRADOR", versiones: 2 });
    // Una pantalla que sigue en la versión 1 ya no puede guardar.
    assert.equal((await request(path, "PUT", { contenido: "viejo", versionEsperada: 1 }, autor)).status, 409);
  });

  await t.test("edición contra restauración en un borrador", async () => {
    const doc = await makeDoc("BORRADOR", autor);
    const path = `/documentos/${doc.id}`;
    assert.equal((await request(path, "PUT", { contenido: "v2", versionEsperada: 1 }, autor)).status, 200);
    const responses = await Promise.all([
      request(path, "PUT", { contenido: "v3", versionEsperada: 2 }, autor),
      request(`${path}/restaurar/${doc.versiones[0].id}`, "POST", { versionEsperada: 2 }, autor),
    ]);
    assert.deepEqual(estados(responses), [200, 409], JSON.stringify(responses));
    const final = await estadoDoc(doc.id);
    assert.equal(final.versiones, 3);
    assert.ok(["v3", "Original"].includes(final.contenido));
  });

  await t.test("dos aprobaciones simultáneas sobre la misma versión base", async () => {
    const doc = await makeDoc("PUBLICADO", autor);
    const ids = [];
    for (const contenido of ["CONCURRENCIA A", "CONCURRENCIA B"]) {
      const created = await request("/propuestas", "POST", { documentoId: doc.id, contenidoPropuesto: contenido, mensaje: "Carrera", versionBase: 1 }, otroAnalista);
      assert.equal(created.status, 201);
      ids.push(created.body.propuesta.id);
    }
    const responses = await Promise.all(ids.map((id) => request(`/propuestas/${id}/aprobar`, "PUT", {}, revisor)));
    assert.deepEqual(estados(responses), [200, 409], JSON.stringify(responses));
    const ganador = responses.find((r) => r.status === 200).body.documento.contenidoActual;
    assert.deepEqual(await estadoDoc(doc.id), { contenido: ganador, estado: "PUBLICADO", versiones: 2 });
    const pendientes = await prisma.propuestaCambio.count({ where: { id: { in: ids }, estado: "PENDIENTE" } });
    assert.equal(pendientes, 1, "La perdedora sigue pendiente y ya no se puede aprobar");
  });

  await t.test("aprobar y rechazar la misma propuesta a la vez", async () => {
    const doc = await makeDoc("PUBLICADO", autor);
    const created = await request("/propuestas", "POST", { documentoId: doc.id, contenidoPropuesto: "DECISIÓN ÚNICA", mensaje: "Carrera", versionBase: 1 }, otroAnalista);
    const id = created.body.propuesta.id;
    const responses = await Promise.all(["aprobar", "rechazar"].map((accion) => request(`/propuestas/${id}/${accion}`, "PUT", {}, revisor)));
    assert.deepEqual(estados(responses), [200, 409], JSON.stringify(responses));
    const { estado } = await prisma.propuestaCambio.findUniqueOrThrow({ where: { id } });
    const final = await estadoDoc(doc.id);
    assert.equal(final.versiones, estado === "APROBADA" ? 2 : 1);
    assert.equal(final.contenido, estado === "APROBADA" ? "DECISIÓN ÚNICA" : "Original");
  });
});
