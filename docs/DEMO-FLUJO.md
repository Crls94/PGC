# Demo local: ciclo de vida, propuesta, revisión e historial

La demo usa una base **separada** cuyo nombre empieza por `pgc_demo_` (nunca
`gestion_conocimiento_db`), la API compilada en `http://127.0.0.1:4014/api` y el
frontend en `http://127.0.0.1:5182/`. Las cuentas de la demo (un ANALISTA y un
REVISOR) se generan con contraseñas aleatorias y se guardan solo en
`%TEMP%/pgc-demo-local.json`, fuera del repositorio.

## Arranque en PowerShell

Requisitos: Node 20+, Docker Desktop y dependencias instaladas (`npm ci` en
`backend` y en `frontend`). Desde la raíz, levantar PostgreSQL con Docker Compose
(ver el [README raíz](../README.md) para el `.env` y el puerto; en esta guía se
asume `POSTGRES_PORT=55432`):

```powershell
docker compose up -d postgres
docker compose ps   # debe aparecer "healthy"
```

**Terminal 1** — preparar la base de demo y arrancar la API:

```powershell
cd backend
npm.cmd run prisma:generate
# Ajustar usuario, contraseña y puerto a los del .env raíz de Docker Compose.
$env:DEMO_DATABASE_URL='postgresql://postgres:postgres123@127.0.0.1:55432/pgc_demo_local?schema=public'
node scripts/demo.cjs prepare      # crea la base si falta y aplica TODAS las migraciones
npm.cmd run build                  # obligatorio: start-demo ejecuta dist/
.\scripts\start-demo.ps1           # API en 4014 con el secreto de la demo
```

**Terminal 2** — cuentas y documento de ejemplo:

```powershell
cd backend
node scripts/demo.cjs seed
$demo = Get-Content (Join-Path $env:TEMP 'pgc-demo-local.json') -Raw | ConvertFrom-Json
$demo | Select-Object email,password,reviewerEmail,reviewerPassword
```

`seed` comprueba primero que la API en 4014 usa esta misma base y secreto. Después
crea (si faltan) el analista, el revisor, la categoría `Demo · Operaciones` y el
documento **«Guía de despliegue»**, y lo deja **PUBLICADO**: el analista lo envía a
revisión y el revisor lo publica. Es repetible y solo avanza lo pendiente.

**Terminal 3** — frontend:

```powershell
cd frontend
$env:VITE_API_URL='http://127.0.0.1:4014/api'
npm.cmd run dev -- --port 5182 --strictPort
```

Abrir **http://127.0.0.1:5182/**. Si Windows devuelve `spawn EPERM`, ejecutar la
terminal fuera del sandbox. Para reiniciar, detener solo esa terminal con Ctrl+C.

### Comprobación previa (5 minutos antes de presentar)

1. `docker compose ps` → `healthy`.
2. `curl.exe http://127.0.0.1:4014/api/health` → `"status":"ok"`.
3. Entrar como analista y abrir «Guía de despliegue»: estado **Publicado** y
   sección «Proponer cambio» visible. Si el detalle da error 500, faltan
   migraciones: repetir `node scripts/demo.cjs prepare` y reiniciar la API.

## Recorrido manual

**Ciclo de vida de un documento (analista → revisor)**

1. Entrar con `email` y `password` (ANALISTA).
2. **Crear documento** con un título único, contenido `FARO FLUJO V1` y categoría
   `Demo · Operaciones`. Se abre el detalle: estado **Borrador**, **Versión 1** en
   el historial. La sección «Proponer cambio» explica que las propuestas se hacen
   sobre documentos publicados: un borrador lo edita su autor directamente.
3. Editar el borrador (Título/Contenido/Motivo) → aparece la **Versión 2**.
4. **Cambiar estado → En revisión**. El contenido queda congelado: ya no se ofrece
   editar. El analista no puede publicar (solo se ofrece volver a Borrador).
5. Cerrar sesión y entrar con `reviewerEmail` y `reviewerPassword` (REVISOR).
   Abrir el documento y **Cambiar estado → Publicado**. El historial de versiones
   no cambia: un cambio de estado no crea versión de contenido.

**Propuesta, revisión y conflicto (sobre «Guía de despliegue», ya publicada)**

6. Como analista, abrir «Guía de despliegue». En **Proponer cambio**, modificar el
   texto, escribir el motivo `Actualizar instrucciones ficticias` y enviar. Aparece
   PENDIENTE con su base; el contenido vigente y el historial no cambian.
7. Enviar una segunda propuesta con la misma base y texto `CAMBIO ANTIGUO`.
8. Como revisor, **Revisar propuestas** → **Comparar propuesta** (la primera):
   vigente, propuesto y motivo en paralelo → **Aprobar**. El documento muestra el
   texto nuevo y una versión más en el historial; **Ver diferencias** entre ambas.
9. En la bandeja, comparar `CAMBIO ANTIGUO`: aviso de base desactualizada y
   aprobación bloqueada. La API también responde 409 si se intenta fuera de la UI.
10. **Devolver para corrección** con una observación obligatoria. Como analista,
    en el detalle o en la bandeja (filtro DEVUELTA), **Corregir y reenviar**
    confirmando que revisó la nueva base. Como revisor, aprobar.
11. Otra propuesta del analista → el revisor la **rechaza** con comentario: el
    contenido y el historial quedan iguales.

**Separación de funciones (para mostrar si preguntan)**

- Nadie decide sobre su propia propuesta ni publica/reactiva su propio documento.
- Un documento publicado no se edita ni se restaura directamente: solo cambia por
  propuestas aprobadas. Restaurar versiones solo existe en borradores.
- En **Propuestas** el analista solo ve sus propuestas y las de sus documentos, sin
  botones de decisión («Solo un Revisor o Administrador puede aprobar, rechazar o
  devolver»); la API devuelve 403 si lo intenta por fuera de la interfaz.

## Contrato y protección frente a conflictos

`POST /propuestas` requiere `versionBase` (entero positivo) y que el documento esté
PUBLICADO. Una base antigua al enviar devuelve 409. Aprobar vuelve a comprobar la
base y que el documento siga publicado dentro de una transacción serializable,
junto con la decisión, la actualización del documento y la nueva versión. Las
decisiones condicionan la escritura a PENDIENTE: ante una carrera, una operación
gana y la otra recibe 409. Las propuestas anteriores a la migración de
`version_base` no se pueden aprobar, solo rechazar.

## Validación automática

Con la API de la demo iniciada y `seed` ejecutado (crea datos adicionales en la base
de demo y borra su propio documento al terminar):

```powershell
cd backend
node --test tests/flujo-demo.integration.cjs
```

Las pruebas de permisos, concurrencia y revisión no usan la base de demo: ver
«Pruebas» en el [README del backend](../backend/README.md).
