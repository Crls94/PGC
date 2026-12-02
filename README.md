# PGC — Plataforma de Gestión de Conocimiento

Plataforma colaborativa de gestión, versionado y revisión de documentación técnica.
Grupo 5 · Herramientas de Desarrollo (UTP).

- **Backend:** Node.js + Express + TypeScript + Prisma + PostgreSQL ([backend/README.md](backend/README.md)).
- **Frontend:** React 19 + Vite + TypeScript ([frontend/README.md](frontend/README.md)).
- **Base de datos:** PostgreSQL 16 en Docker Compose.

## Qué hace

Cada documento tiene un **historial de versiones** (con comparación línea a línea) y un
**ciclo de vida** con permisos por rol (ANALISTA, REVISOR, ADMIN):

```
BORRADOR ──enviar──▶ EN_REVISION ──publicar──▶ PUBLICADO ──retirar──▶ OBSOLETO
   ▲                     │                         ▲                     │
   └──retirar/devolver───┘                         └─────reactivar───────┘
```

- Un borrador solo lo ven y editan su autor y ADMIN; ahí se puede restaurar una versión anterior.
- Nadie publica ni reactiva su propio documento; publicar es tarea de REVISOR/ADMIN.
- Un documento **publicado** solo cambia mediante **propuestas de cambio** que otra persona
  aprueba, rechaza o devuelve para corrección. Cada propuesta guarda su versión base:
  si el documento cambió, no se puede aprobar (409) y el autor debe reenviarla.
- Las reglas viven en un solo lugar: [backend/src/services/permisos.ts](backend/src/services/permisos.ts).

## Arranque desde cero (Windows, PowerShell)

Requisitos: **Git**, **Node.js 20+** con npm y **Docker Desktop** en ejecución.
Todos los comandos se ejecutan desde la raíz del repositorio salvo que se indique.

### 1. Dependencias

```powershell
cd backend;  npm.cmd ci; cd ..
cd frontend; npm.cmd ci; cd ..
```

### 2. Variables de entorno (no se versionan)

```powershell
if (!(Test-Path .env))          { Copy-Item .env.example .env }
if (!(Test-Path backend/.env))  { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

- **`.env` (raíz, Docker Compose):** usuario, contraseña, base y `POSTGRES_PORT`. Si ya tienes
  un PostgreSQL local usando el 5432, pon `POSTGRES_PORT=55432` (u otro puerto libre).
- **`backend/.env`:** `DATABASE_URL` con el **mismo** usuario, contraseña y puerto que el `.env`
  raíz (p. ej. `postgresql://postgres:<contraseña>@127.0.0.1:55432/gestion_conocimiento_db?schema=public`;
  codifica para URL los caracteres especiales de la contraseña). Genera `JWT_SECRET` (la API
  **no arranca** sin él) y pégalo en `backend/.env`:

  ```powershell
  node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
  ```

- **`frontend/.env`:** `VITE_API_URL=http://localhost:4000/api` (valor por defecto).

### 3. Base de datos

```powershell
docker compose up -d postgres
docker compose ps          # esperar a que el contenedor postgres_db figure como "healthy"
```

### 4. Backend (API en http://localhost:4000)

```powershell
cd backend
npm.cmd run prisma:generate
npm.cmd run prisma:deploy     # aplica las migraciones versionadas; se puede repetir
npm.cmd run build
npm.cmd start                 # o "npm.cmd run dev" para recarga en vivo
```

En otra terminal: `curl.exe http://localhost:4000/api/health` debe responder `"status":"ok"` y
`curl.exe http://localhost:4000/api/categorias` HTTP 200 (lectura real de PostgreSQL).

### 5. Frontend (http://127.0.0.1:5181)

```powershell
cd frontend
npm.cmd run dev -- --port 5181 --strictPort
```

### 6. Cuentas y roles

- **Registro** desde la pantalla de acceso: siempre crea un **ANALISTA** (contraseña de
  8 caracteres como mínimo). El rol enviado por el cliente se ignora.
- **REVISOR / ADMIN:** no se crean por la API. Registra la cuenta y cambia su `rol` en la base,
  por ejemplo con `npm.cmd run prisma:studio` (desde `backend`) → tabla `usuarios`, o carga
  las cuentas de demo con el seed (apartado 7).
- Tras 5 intentos fallidos de inicio de sesión de una cuenta, la API responde 429 hasta 15 minutos (el límite vive en memoria y se reinicia con la API).

### 7. Datos de ejemplo (seed): 5 documentos y cuentas de demo

`backend/prisma/seed.ts` carga 5 documentos publicados, 5 categorías, etiquetas y una
propuesta pendiente sobre «Guía de Arquitectura de Microservicios», lista para revisar.

> ⚠️ **El seed BORRA todos los datos de la base de destino (usuarios incluidos)** antes de
> cargar los de ejemplo. Úsalo solo en una base local de desarrollo o de demo.

Antes de borrar nada, exige tres condiciones; si falta alguna, se detiene con un mensaje
que indica cuál:

| Condición | Para qué |
| :--- | :--- |
| `NODE_ENV` distinto de `production` | No se ejecuta nunca en producción. |
| `PGC_SEED_CONFIRMAR` = nombre exacto de la base (p. ej. `gestion_conocimiento_db`) | Confirmar a propósito qué base se va a vaciar. |
| `PGC_SEED_PASSWORD` = contraseña de las cuentas de demo | Sin valor por defecto. Misma política que el registro: de 8 caracteres a 72 bytes. |

```powershell
cd backend
$env:PGC_SEED_CONFIRMAR = 'gestion_conocimiento_db'
$env:PGC_SEED_PASSWORD  = '<elige una contraseña de 8+ caracteres>'
npx prisma db seed
Remove-Item Env:PGC_SEED_PASSWORD   # no dejarla en la sesión
```

Cuentas de demo que crea (todas con la contraseña de `PGC_SEED_PASSWORD`):

| Correo | Rol | Uso en la demo |
| :--- | :--- | :--- |
| `admin@hitss.com` | ADMIN | Todo, salvo decidir sobre sus propias propuestas o publicar lo propio. |
| `revisor@hitss.com` | REVISOR | Autor de los 5 documentos; aprueba, rechaza o devuelve propuestas ajenas. |
| `analista@hitss.com` | ANALISTA | Autor de la propuesta pendiente; crea borradores y propone cambios. |

La contraseña no se guarda en el repositorio: compártela con el equipo por un canal privado.
Prisma también ejecuta el seed tras `npx prisma migrate reset`, con las mismas condiciones.

## Demo con datos de ejemplo (cuentas demo)

Para la presentación se usa una base **separada** (`pgc_demo_*`) con un ANALISTA y un REVISOR
de demostración y el documento publicado «Guía de despliegue». Resumen (detalle y recorrido
completo en [docs/DEMO-FLUJO.md](docs/DEMO-FLUJO.md)):

```powershell
# Terminal 1 (backend): crear/migrar la base de demo, compilar y arrancar la API en 4014
$env:DEMO_DATABASE_URL='postgresql://postgres:<contraseña>@127.0.0.1:55432/pgc_demo_local?schema=public'
node scripts/demo.cjs prepare; npm.cmd run build; .\scripts\start-demo.ps1

# Terminal 2 (backend): cuentas demo y documento de ejemplo (repetible)
node scripts/demo.cjs seed
Get-Content (Join-Path $env:TEMP 'pgc-demo-local.json') -Raw | ConvertFrom-Json |
  Select-Object email,password,reviewerEmail,reviewerPassword

# Terminal 3 (frontend): http://127.0.0.1:5182
$env:VITE_API_URL='http://127.0.0.1:4014/api'; npm.cmd run dev -- --port 5182 --strictPort
```

Las credenciales demo son aleatorias y se guardan solo en `%TEMP%/pgc-demo-local.json`.

## Pruebas

- **Frontend** (sin base de datos): `cd frontend; npm.cmd test`.
- **Backend** (integración HTTP): usan **solo** una base cuyo nombre empiece por
  `pgc_permissions_test_` y se niegan a ejecutarse con cualquier otra. Ver la sección
  «Pruebas» de [backend/README.md](backend/README.md).

## Problemas frecuentes

| Síntoma | Causa y solución |
| --- | --- |
| `JWT_SECRET es obligatorio` al arrancar | Falta `JWT_SECRET` en `backend/.env` (paso 2). |
| Prisma `P1000`/`P1001` | `DATABASE_URL` no coincide con el `.env` raíz o Docker no está en marcha. |
| `port is already allocated` en Docker | Cambia `POSTGRES_PORT` en el `.env` raíz y en `DATABASE_URL`. |
| Error 500 al abrir un documento | Faltan migraciones: `npm.cmd run prisma:deploy` y reiniciar la API. |
| La interfaz no ve cambios del backend | `start` y `start-demo` ejecutan `dist/`: repetir `npm.cmd run build`. |
| `spawn EPERM` en Windows | Ejecutar la terminal fuera del sandbox o como usuario normal. |

## Documentación

- [backend/README.md](backend/README.md): endpoints, reglas de permisos y pruebas.
- [frontend/README.md](frontend/README.md): pantallas y comprobaciones del cliente.
- [docs/DEMO-FLUJO.md](docs/DEMO-FLUJO.md): guion de la demo.
- [docs/REVISION-COLABORATIVA.md](docs/REVISION-COLABORATIVA.md): devolución y reenvío de propuestas.
