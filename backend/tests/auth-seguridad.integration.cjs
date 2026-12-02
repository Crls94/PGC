const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { iniciarApiAislada } = require("./helpers/api-aislada.cjs");

// Validación de entradas en autenticación, política mínima de contraseñas, límite de
// intentos fallidos de login y respuestas de error sin detalles internos.
// Requiere `npm run build` y DATABASE_URL hacia una base pgc_permissions_test_* migrada.
test("autenticación: validación, contraseñas, límite de intentos y errores", async (t) => {
  const { request, makeUser, limpiarAlFinal } = await iniciarApiAislada(t, { port: 4007 });
  const email = () => `${randomUUID()}@example.test`;
  const sinDetalles = (response, label) => assert.equal(response.body.error, undefined, `${label}: sin detalle interno`);

  await t.test("registro valida tipos, correo y longitud de la contraseña", async () => {
    const invalidos = [
      { nombre: "Prueba", email: email(), password: "corta7c" },
      { nombre: "Prueba", email: email(), password: 12345678 },
      { nombre: "Prueba", email: 42, password: "suficiente" },
      { nombre: "Prueba", email: "sin-arroba", password: "suficiente" },
      { nombre: ["Prueba"], email: email(), password: "suficiente" },
      { nombre: "Prueba", email: email(), password: "x".repeat(73) },
      {},
    ];
    for (const body of invalidos) {
      const result = await request("/auth/register", "POST", body);
      assert.equal(result.status, 400, JSON.stringify(body));
      sinDetalles(result, "registro inválido");
    }
    const correo = email();
    const ok = await request("/auth/register", "POST", { nombre: "Prueba", email: correo, password: "ocho1234", rol: "ADMIN" });
    assert.equal(ok.status, 201);
    limpiarAlFinal(ok.body.usuario.id);
    assert.equal(ok.body.usuario.rol, "ANALISTA");
    assert.equal((await request("/auth/register", "POST", { nombre: "Otra", email: correo.toUpperCase(), password: "ocho1234" })).status, 409);
  });

  await t.test("login valida tipos y responde JSON ante cuerpos mal formados", async () => {
    for (const body of [{ email: 1, password: "x" }, { email: "a@b.co", password: {} }, {}]) {
      const result = await request("/auth/login", "POST", body);
      assert.equal(result.status, 400, JSON.stringify(body));
      sinDetalles(result, "login inválido");
    }
    const response = await fetch("http://127.0.0.1:4007/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{no es json",
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.message, "El cuerpo de la solicitud no es un JSON válido");
    assert.equal(body.stack, undefined);
  });

  await t.test("cinco fallos bloquean la cuenta desde esa IP; un acierto previo reinicia el contador", async () => {
    const correo = email();
    const password = "contraseña-correcta";
    const registered = await request("/auth/register", "POST", { nombre: "Bloqueo", email: correo, password });
    limpiarAlFinal(registered.body.usuario.id);
    for (let i = 0; i < 4; i++) assert.equal((await request("/auth/login", "POST", { email: correo, password: "mala" })).status, 401);
    assert.equal((await request("/auth/login", "POST", { email: correo, password })).status, 200, "Un acierto limpia los fallos");
    for (let i = 0; i < 5; i++) assert.equal((await request("/auth/login", "POST", { email: correo, password: "mala" })).status, 401);
    const response = await fetch("http://127.0.0.1:4007/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: correo.toUpperCase(), password }),
    });
    assert.equal(response.status, 429, "Bloqueado incluso con la contraseña correcta y otro uso de mayúsculas");
    assert.ok(Number(response.headers.get("retry-after")) > 0);
    // Otra cuenta desde la misma IP sigue pudiendo entrar (límite por IP mayor).
    const otro = email();
    limpiarAlFinal((await request("/auth/register", "POST", { nombre: "Otra", email: otro, password })).body.usuario.id);
    assert.equal((await request("/auth/login", "POST", { email: otro, password })).status, 200);
  });

  await t.test("errores de datos no revelan detalles de la base", async () => {
    const autor = await makeUser("ANALISTA");
    const result = await request("/documentos", "POST", { titulo: "X", contenido: "Y", categoriaId: randomUUID() }, autor);
    assert.equal(result.status, 400);
    sinDetalles(result, "categoría inexistente");
    assert.doesNotMatch(JSON.stringify(result.body), /prisma|constraint|foreign key/i);
    const relacion = await request("/documentos", "POST", { titulo: "X", contenido: "Y", documentosRelacionadosIds: [randomUUID()] }, autor);
    assert.equal(relacion.status, 400);
    const categoria = await request("/categorias", "POST", { nombre: 42 }, autor);
    assert.equal(categoria.status, 400);
    assert.equal((await request("/categorias/etiquetas", "POST", { nombre: { a: 1 } }, autor)).status, 400);
  });
});
