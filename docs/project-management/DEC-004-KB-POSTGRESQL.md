# DEC-004 — Knowledge Base maestra en PostgreSQL (reemplaza Airtable)

- Fecha: 22 de diciembre de 2026
- Rol: TPO
- Estado: **ACTIVE** (dirección aprobada por el PO)
- Reemplaza: DEC-004 anterior ("Airtable como KB maestra")
- Origen: instrucción del PO en la sesión del 22 de diciembre de 2026:
  "vamos a reemplazar airtable por postgresql".

## Decisión

La Knowledge Base maestra de English Learning System (las 14 tablas del modelo
conceptual, HANDOFF MASTER §7.2) se guarda en PostgreSQL, no en Airtable.

La KB usa el mismo stack y la misma configuración que Treoo (rama
`codex/oci-demo-release-20261123`): PostgreSQL 16, Drizzle ORM y migraciones
Drizzle. La KB vive en el esquema `kb` de la base `treoo`. No hay un segundo
Docker Compose ni un segundo `.env.example`.

## Consecuencias

- Airtable deja de ser la fuente maestra de la KB. No se necesita la URL ni el
  Base ID de Airtable; OPEN-06 deja de ser un bloqueo.
- La KB maestra vive en el esquema `kb` de la base `treoo`, con su propia
  migración Drizzle (`0004_kb_schema.sql`).
- Separación (DEC-006): las tablas `kb.*` no tienen `academy_id` ni datos de
  estudiantes, y el esquema `treoo` no tiene llaves foráneas hacia `kb`.
- Se mantienen DEC-005 (Knowledge Repository abstraction) y DEC-006.
- DEC-003 (IndexedDB como persistencia local) se mantiene para Student Data; la
  sincronización PostgreSQL → caché local corresponde a EPIC-02 HU-21 y debe
  actualizarse.
- Solo se implementa lo confirmado por el handoff (§7.2): 14 tablas, su prefijo
  y su finalidad. Cada tabla tiene solo `code` (clave primaria con CHECK de
  prefijo). Los campos, relaciones, tablas de enlace y triggers son una
  **propuesta explícita** en `docs/KNOWLEDGE-BASE.md`; no se implementan hasta
  recibir el diccionario de datos y los CSV, y no crean obligaciones de modelo.
- No se crean tablas de Topics (OPEN-07).
- Si el PO decide que English Learning System es un producto separado (P-01),
  el esquema `kb` se mueve a su propia base o servidor mediante otra decisión.

## Implementación

| Elemento | Ruta |
|---|---|
| Esquema Drizzle `kb` (14 tablas confirmadas, solo `code`) | `apps/api/src/db/kb-schema.ts` |
| Migración Drizzle (esquema `kb` y CHECK de prefijo) | `apps/api/drizzle/0004_kb_schema.sql` |
| Configuración Drizzle (filtra `treoo` y `kb`) | `apps/api/drizzle.config.ts` |
| Configuración única de PostgreSQL 16 | `docker-compose.yml`, `.env.example` |
| Guía de uso y modelo | `docs/KNOWLEDGE-BASE.md` |

Verificado el 22 de diciembre de 2026 sobre **PostgreSQL 16.16 real** (binarios
x86_64, instancia temporal con `initdb` y `pg_ctl`, puerto 55434, base
`treoo_test`): 5 migraciones Drizzle aplicadas (`0000`–`0004`); 14 tablas en
`kb` (solo las del handoff), 14
columnas (`code` en cada tabla), 0 llaves foráneas, 14 CHECK de prefijo y 0
triggers; CHECK rechaza prefijos inválidos (`23514`); la suite completa de `apps/api`
pasa 59 de 59 pruebas en 8 archivos; `npm run typecheck` sin errores. Detalle en
[docs/KNOWLEDGE-BASE.md](../../docs/KNOWLEDGE-BASE.md).

Docker Compose: la sesión no tiene Docker, así que `docker compose up` no se
ejecutó. `docker compose config` (v5.8.1) validó `docker-compose.yml` con código
0 y la imagen `postgres:16-alpine` existe en Docker Hub. Queda pendiente
probarlo en una máquina con Docker.

## Pendientes

- Recibir el diccionario de datos y los CSV para reconciliar columnas, tipos y relaciones; añadir la migración `0005` solo con lo aprobado.
- Definir el mapeo de IDs de Airtable a los códigos con prefijo.
- Decidir la implementación física de Topics (OPEN-07).
- Decidir el alojamiento definitivo de la base y el acceso.
- Actualizar EPIC-02 HU-21 (sincronización con la caché local).
