# Backend API - Plataforma de Gestión de Conocimiento (Micro-SaaS)

Servicio backend desarrollado con **Node.js**, **Express**, **TypeScript** y **Prisma ORM**, conectado a una base de datos relacional **PostgreSQL**.

---

## 🏗️ Arquitectura del Proyecto

```text
backend/
├── prisma/
│   └── schema.prisma         # Modelos de datos (Usuarios, Roles, Documentos, Versiones, Propuestas)
├── src/
│   ├── config/               # Configuración global y cliente Prisma (db.ts)
│   ├── controllers/          # Controladores que procesan solicitudes HTTP
│   ├── middlewares/          # Autenticación JWT, verificación de roles (RBAC)
│   ├── routes/               # Definición y enrutamiento de endpoints REST
│   ├── services/             # Lógica de negocio (versionado tipo Git, diffs, aprobaciones)
│   └── index.ts              # Punto de entrada del servidor Express
├── .env.example              # Variables de entorno requeridas
├── package.json              # Dependencias y scripts de desarrollo
└── tsconfig.json             # Configuración del compilador TypeScript
```

---

## Arranque local reproducible

Ejecutar los siguientes comandos en PowerShell. Desde la raíz, crear los archivos
locales solo si aún no existen.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

Editar el archivo raíz `.env` con los valores de PostgreSQL usados por Compose.
Si 5432 está ocupado, establecer `POSTGRES_PORT=55432`. En `backend/.env`,
ajustar `DATABASE_URL` con el mismo usuario, contraseña, base y puerto publicado.
Por ejemplo, con las credenciales locales del archivo de ejemplo y puerto alternativo
se usa `postgresql://postgres:postgres123@127.0.0.1:55432/gestion_conocimiento_db?schema=public`.
Codificar los caracteres especiales de usuario y contraseña para una URL.
La API usa `PORT=4000` por defecto. Los scripts precargan dotenv desde el directorio backend.

Generar un secreto local con el siguiente comando y colocar el resultado en
`JWT_SECRET` dentro de `backend/.env`.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
docker compose up -d postgres
docker compose ps
Set-Location backend
npm ci
npm run prisma:generate
npm run prisma:deploy
npm run prisma:status
npm run build
npm start
```

En otra terminal, verificar tanto el proceso HTTP como una lectura de PostgreSQL.

```powershell
curl.exe -i http://localhost:4000/api/health
curl.exe -i http://localhost:4000/api/categorias
```

La segunda consulta debe devolver HTTP 200 con `categorias`, que será un arreglo
vacío en una base nueva. Para desarrollo usar `npm run dev` desde backend.
`prisma:deploy` aplica las migraciones existentes y puede repetirse.
`prisma:migrate` se reserva para crear nuevas migraciones durante el desarrollo.
Los archivos `.env` están ignorados por Git. Versionar solamente sus ejemplos,
el esquema y las migraciones. Las credenciales de ejemplo son para uso local.

### Base existente creada con db push

Antes de aplicar esta migración sobre una base con tablas, hacer un respaldo y
verificar que su esquema coincide con `prisma/schema.prisma`. La migración inicial
crea las tablas y debe registrarse como ya aplicada cuando esas tablas ya existen.
Desde backend, con `DATABASE_URL` apuntando a esa base, el siguiente comando permite
comprobar diferencias sin escribir en ella.

```powershell
npx prisma migrate diff --from-url "$env:DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
```

Para ese comando establecer explícitamente `$env:DATABASE_URL` desde la configuración
local. El código de salida 0 indica coincidencia y 2 indica diferencias.
Solo tras confirmar coincidencia y disponer de respaldo, registrar la base inicial.

```powershell
npx prisma migrate resolve --applied 20261112000000_init
npm run prisma:deploy
```

Si hay diferencias, revisarlas antes de continuar. Conservar los volúmenes y
evitar comandos de reset durante esta adopción.

## 🚀 Requisitos Previos

1. **Node.js** (v20 o superior LTS) y **npm**.
2. **Docker Desktop** (para la base de datos PostgreSQL).

El arranque completo desde cero (Docker, `.env`, migraciones, build, frontend y cuentas)
está en el [README raíz](../README.md).

---

## 🛠️ Comandos Disponibles

* `npm ci` : Instala las dependencias fijadas en package-lock.json.
* `npm run dev` : Inicia el servidor en modo desarrollo con recarga en vivo (`tsx watch`).
* `npm run build` : Compila el código TypeScript a JavaScript en `./dist`.
* `npm run start` : Inicia el servidor compilado (`dist/`). Repetir `build` tras cada cambio.
* `npm run prisma:generate` : Genera el cliente tipado de Prisma.
* `npm run prisma:migrate` : Crea migraciones durante el desarrollo.
* `npm run prisma:deploy` : Aplica las migraciones versionadas.
* `npm run prisma:status` : Comprueba el estado de las migraciones.
* `npm run prisma:studio` : Abre Prisma Studio (p. ej. para asignar el rol REVISOR o ADMIN).

Migraciones versionadas, en orden: `20261112000000_init`, `20261114000000_propuesta_version_base`,
`20261117020000_propuesta_devuelta` y `20261128000000_cambios_estado` (historial de estados).

---

## 🔐 Reglas de permisos

Implementadas en [`src/services/permisos.ts`](src/services/permisos.ts) y aplicadas en todos los
endpoints de documentos y propuestas. El detalle de un documento devuelve `permisos`
(`editar`, `eliminar`, `restaurar`, `proponer`, `estadosPermitidos`) para que el frontend
solo ofrezca lo que el backend acepta.

| Acción | Quién puede |
| :--- | :--- |
| Ver | ADMIN y el autor siempre. BORRADOR: nadie más. EN_REVISION: también REVISOR. PUBLICADO/OBSOLETO: todos. Lo que no se puede ver responde **404**. |
| Editar contenido/título/categoría | Solo en BORRADOR, su autor o ADMIN. |
| Restaurar una versión | Solo en BORRADOR, su autor o ADMIN (crea una versión nueva). |
| BORRADOR → EN_REVISION | Autor o ADMIN. |
| EN_REVISION → PUBLICADO | REVISOR/ADMIN que **no** sea el autor. |
| EN_REVISION → BORRADOR | Autor (retirar) o REVISOR/ADMIN (devolver). |
| PUBLICADO → OBSOLETO | REVISOR/ADMIN. |
| OBSOLETO → PUBLICADO | REVISOR/ADMIN que **no** sea el autor. |
| Eliminar | Autor sobre su BORRADOR; ADMIN en cualquier estado. |
| Proponer cambio | Cualquiera que vea el documento, solo si está PUBLICADO. |
| Aprobar / rechazar / devolver | REVISOR/ADMIN, nunca sobre su propia propuesta. |
| Reenviar propuesta devuelta | Solo su autor. |

Un cambio de estado se registra en `cambios_estado` (desde, hacia, motivo, autor, fecha) y
**no** crea una versión de contenido, para no invalidar las propuestas pendientes.

---

## 📡 Catálogo de Endpoints de la API (`http://localhost:4000/api`)

Errores: 400 datos inválidos, 401 sin sesión, 403 sin permiso, 404 inexistente o no visible,
409 conflicto de versión o de estado, 429 demasiados intentos. Las respuestas de error nunca
incluyen detalles internos (mensajes de Prisma o stack).

### 1. Autenticación (`/api/auth`)
| Método | Endpoint | Descripción | Requiere Auth |
| :--- | :--- | :--- | :---: |
| `POST` | `/api/auth/register` | Registro (`nombre`, `email`, `password` de 8 a 72 bytes). Siempre asigna ANALISTA e ignora el rol enviado | No |
| `POST` | `/api/auth/login` | Inicio de sesión (`email`, `password`) → `token` (24 h) y `usuario`. 5 fallos por cuenta e IP (o 20 por IP) en 15 min → 429 | No |
| `GET` | `/api/auth/me` | Perfil del usuario autenticado | Sí |

### 2. Documentos (`/api/documentos`)
| Método | Endpoint | Descripción | Requiere Auth |
| :--- | :--- | :--- | :---: |
| `GET` | `/api/documentos` | Lista los documentos visibles (`?busqueda=`, `?categoriaId=`, `?estado=`) | Sí |
| `POST` | `/api/documentos` | Crea en BORRADOR con su versión 1 (`titulo`, `contenido`, `categoriaId`, `etiquetas`, `documentosRelacionadosIds`) | Sí |
| `GET` | `/api/documentos/:id` | Detalle con versiones, relaciones visibles, `cambiosEstado` y `permisos` | Sí |
| `PUT` | `/api/documentos/:id` | Edita (`titulo`, `contenido`, `categoriaId`, `mensajeCambio` → nueva versión) y/o cambia `estado`. `versionEsperada` opcional: si no coincide → 409 | Sí |
| `DELETE`| `/api/documentos/:id` | Elimina con su historial (ver reglas) | Sí |

### 3. Versiones y diffs (`/api/documentos/:id/...`)
| Método | Endpoint | Descripción | Requiere Auth |
| :--- | :--- | :--- | :---: |
| `GET` | `/api/documentos/:id/versiones` | Historial de versiones, de la más reciente a la más antigua | Sí |
| `GET` | `/api/documentos/:id/diff?v1=1&v2=2` | Diferencias línea a línea entre dos versiones | Sí |
| `POST` | `/api/documentos/:id/restaurar/:versionId` | Restaura una versión de un borrador creando una versión nueva (`versionEsperada` opcional) | Sí |

### 4. Propuestas de cambio (`/api/propuestas`)
| Método | Endpoint | Descripción | Roles |
| :--- | :--- | :--- | :---: |
| `GET` | `/api/propuestas` | Lista (`?estado=`, `?documentoId=`). El ANALISTA solo ve las suyas y las de sus documentos. Incluye `documento.versionActual` | Autenticado |
| `POST` | `/api/propuestas` | Envía (`documentoId`, `contenidoPropuesto`, `mensaje`, `versionBase`) sobre un PUBLICADO | Autenticado |
| `PUT` | `/api/propuestas/:id/aprobar` | Aplica el cambio y crea versión si la base sigue vigente y el documento sigue publicado (`comentarioRevision`) | **REVISOR**, **ADMIN** |
| `PUT` | `/api/propuestas/:id/rechazar`| Rechaza sin tocar el documento (`comentarioRevision`) | **REVISOR**, **ADMIN** |
| `PUT` | `/api/propuestas/:id/devolver`| Devuelve para corrección; `comentarioRevision` obligatorio | **REVISOR**, **ADMIN** |
| `PUT` | `/api/propuestas/:id/reenviar`| El autor corrige una DEVUELTA (`contenidoPropuesto`, `mensaje`, `versionBase`, `baseRevisada`) | Autor |

### 5. Categorías y Etiquetas (`/api/categorias`)
| Método | Endpoint | Descripción | Requiere Auth |
| :--- | :--- | :--- | :---: |
| `GET` | `/api/categorias` | Listar categorías disponibles | No |
| `POST` | `/api/categorias` | Crear una nueva categoría (`nombre`, `descripcion`) | Sí |
| `GET` | `/api/categorias/etiquetas` | Listar etiquetas existentes | No |
| `POST` | `/api/categorias/etiquetas` | Crear una nueva etiqueta (`nombre`) | Sí |

---

## 🔑 JWT

La API exige `JWT_SECRET` no vacío al arrancar (no hay clave de respaldo). Generarlo con
`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` y guardarlo
solo en `backend/.env`. Cambiarlo invalida los tokens emitidos. En cada petición el
middleware relee rol y estado `activo` desde la base: desactivar una cuenta corta su acceso
aunque su token siga vigente.

---

## 🧪 Pruebas

Todas las pruebas de integración comprueban el nombre de la base antes de escribir, así que
nunca se ejecutan contra `gestion_conocimiento_db`.

### Pruebas aisladas (base `pgc_permissions_test_*`)

Cada prueba arranca su propia API compilada con un secreto aleatorio, crea sus usuarios y
documentos y los borra al terminar.

```powershell
# Desde la raíz: crear la base de prueba en el contenedor de Docker Compose (una vez)
docker exec postgres_db psql -U postgres -c "CREATE DATABASE pgc_permissions_test_local"

cd backend
$env:DATABASE_URL='postgresql://postgres:<contraseña>@127.0.0.1:<POSTGRES_PORT>/pgc_permissions_test_local?schema=public'
npm.cmd run prisma:deploy
npm.cmd run build
node --test --test-concurrency=1 tests/permisos.integration.cjs tests/permisos-matriz.integration.cjs tests/concurrencia.integration.cjs tests/revision-colaborativa.integration.cjs tests/auth-seguridad.integration.cjs
```

| Prueba | Cubre | Puerto |
| :--- | :--- | :---: |
| `permisos.integration.cjs` | Registro siempre ANALISTA; 403 al editar/restaurar un publicado; aprobar y rechazar | 4003 |
| `permisos-matriz.integration.cjs` | Matriz completa rol × estado × autoría, visibilidad (404), historial de estados, auto-revisión | 4004 |
| `concurrencia.integration.cjs` | Carreras edición/edición, edición/restauración, aprobación/aprobación y aprobar/rechazar: 200 + 409 | 4005 |
| `revision-colaborativa.integration.cjs` | Aprobar, rechazar, devolver, reenviar con nueva base y propuestas sin base | 4006 |
| `auth-seguridad.integration.cjs` | Validación de registro/login, contraseñas, límite de intentos (429), errores sin detalles | 4007 |

### Pruebas sobre la API de la demo (base `pgc_demo_*`)

Requieren la demo en marcha y `seed` ejecutado (ver [docs/DEMO-FLUJO.md](../docs/DEMO-FLUJO.md)).
Escriben datos adicionales en esa base: no ejecutarlas contra una demo que quieras conservar intacta.

```powershell
node --test tests/flujo-demo.integration.cjs
# cierre-validaciones exige una base pgc_demo_audit_* o pgc_demo_test_*:
$env:PGC_TEST_CONFIG = Join-Path $env:TEMP 'pgc-demo-local.json'
$env:PGC_TEST_API_URL = 'http://127.0.0.1:4014/api'
node --test tests/cierre-validaciones.integration.cjs
```

`migrations-integration.cjs` comprueba una instalación limpia y una actualización con datos
antiguos; lee la URL base de `%TEMP%/pgc-frontend-database-url.txt` y crea las bases
`pgc_integration_fresh_20261117` y `pgc_integration_upgrade_20261117`.
