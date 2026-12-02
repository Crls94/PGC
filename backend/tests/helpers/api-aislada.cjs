const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const jwt = require("jsonwebtoken");

/**
 * Arranca la API compilada (dist/) contra una base pgc_permissions_test_* con un secreto
 * JWT aleatorio, y ofrece utilidades para crear usuarios y documentos de prueba.
 * Al terminar detiene la API y borra solo los datos de los usuarios que creó.
 * Requiere DATABASE_URL apuntando a esa base ya migrada y `npm run build` previo.
 */
async function iniciarApiAislada(t, { port }) {
  const database = new URL(process.env.DATABASE_URL);
  assert.match(database.pathname, /^\/pgc_permissions_test_/,
    "Usar exclusivamente una base pgc_permissions_test_* migrada");
  const prisma = new PrismaClient();
  const secret = randomUUID();
  const server = spawn(process.execPath, ["--require", "dotenv/config", "dist/index.js"], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(port), JWT_SECRET: secret }, stdio: "pipe",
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
    const token = typeof user === "string" ? user : user?.token;
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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

  async function makeDoc(estado, owner, contenido = "Original") {
    return prisma.documento.create({
      data: {
        titulo: `Prueba ${estado}`, contenidoActual: contenido, estado, autorId: owner.id,
        versiones: { create: { numeroVersion: 1, contenido, mensajeCambio: "Inicial", autorId: owner.id } },
      },
      include: { versiones: true },
    });
  }

  /** Contenido vigente y número de versiones, leídos directamente de la base. */
  async function estadoDoc(id) {
    const doc = await prisma.documento.findUniqueOrThrow({ where: { id } });
    return { contenido: doc.contenidoActual, estado: doc.estado, versiones: await prisma.version.count({ where: { documentoId: id } }) };
  }

  /** Marca para limpieza un usuario creado por la API (p. ej. con /auth/register). */
  const limpiarAlFinal = (id) => userIds.push(id);

  return { prisma, request, makeUser, makeDoc, estadoDoc, limpiarAlFinal };
}

module.exports = { iniciarApiAislada };
