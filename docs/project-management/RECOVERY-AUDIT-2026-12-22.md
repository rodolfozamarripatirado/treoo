# Auditoría de recuperación · HANDOFF MASTER — English Learning System

- Fecha: 22 de diciembre de 2026
- Rol: TPO
- Fuente: HANDOFF MASTER v1.0 (22 dic 2026)
- Estado: primera entrega de la Etapa 1 (recuperación y reconciliación). Solo lectura sobre GitHub y Notion. Sin cambios en el código.

Etiquetas usadas: **Documented** (existe el documento), **Implemented** (existe código), **Tested** (hay ejecución registrada), **Verifiable** (se comprobó en esta sesión), **Pending** (sin comprobar).

## 1. Qué se pudo comprobar y qué no

| Fuente | Resultado | Estado |
|---|---|---|
| GitHub conectado (`rodolfozamarripatirado/treoo`) | Acceso completo. `fetch` de 4 ramas | Verifiable |
| GitHub `rodolfozamarripatirado/English-Learn` | `git ls-remote` pide credenciales (privado o inexistente). No accesible | Pending (OPEN-01) |
| Directorio local `D:\Projects\English Learn` | Está en el equipo Windows del PO, no en esta sesión | Pending |
| Notion (cuenta "Notion de Ivan") | Conectada. La búsqueda de "English" no devuelve páginas. Las búsquedas de EPIC-01/02/13 solo devuelven páginas SAM/AOG/CORE. La página raíz "Sistema de Aprendizaje de Idiomas — English Learning System" y sus épicas no están compartidas con esta integración | Pending |
| Airtable | Sin integración ni credenciales. Base ID y URL no recuperados | Pending (OPEN-06) |
| Archivos locales / ZIP de Knowledge Base | No están en este espacio de trabajo | Pending |

No se ejecutaron pruebas ni compilaciones. No se expusieron secretos. No se modificó Notion ni el remoto.

## 2. Hallazgo principal: el repositorio accesible es Treoo, no English-Learn

El único repositorio GitHub accesible es `rodolfozamarripatirado/treoo`. Su README dice: "Treoo: plataforma SaaS para academias de inglés presencial." No es el producto del handoff.

| Aspecto | HANDOFF MASTER (English Learning System) | Repositorio accesible (Treoo) |
|---|---|---|
| Producto | Plataforma personal adaptativa, local-first | SaaS multi-academia para academias presenciales |
| Persistencia | IndexedDB (DEC-003) | PostgreSQL 16 + Drizzle |
| Autenticación | Sin cuentas (DEC-002) | Login con Argon2id, sesión en cookie, roles admin/teacher/student |
| IA | NVIDIA API (DEC-008) | `manual` / `mock` / `ollama` (qwen3:8b, qwen3-vl:4b-instruct) + modo OpenRouter |
| Knowledge Base | Airtable (DEC-004) | No hay Knowledge Base ni referencias a Airtable |
| Sesión | Exactamente 100 ejercicios (DEC-009) | Ejercicios por lección, máximo 3 intentos |
| Épicas | 13 épicas, 146 HUs provisionales | No hay EPIC-01..13 ni HUs |
| Frontend | React + TS + Vite (recomendado, DT-01) | React 18 + Vite + TypeScript estricto |

Búsqueda en la rama `codex/oci-demo-release-20261123`: 0 coincidencias de `English Learning System`, `EPIC-0x`, `Knowledge Base`, `Airtable` o `NVIDIA`.

Conclusión: el handoff no describe el proyecto que está en el repositorio conectado. Esto bloquea la Etapa 1 completa (conciliar Notion contra GitHub y recuperar HU-03 / HU-12).

## 3. Inventario verificado de GitHub (`rodolfozamarripatirado/treoo`)

| Rama | Último commit | Fecha | Archivos | Contenido |
|---|---|---|---|---|
| `main` (por defecto) | `fef4044` | 2026-11-15 | 2 | `README.md` (1 línea) y `docs/project-management/README.md` |
| `claude/mvp` | `904489f` | 2026-11-23 | 98 | MVP Treoo v1–v3 + enablers |
| `codex/oci-demo-release-20261123` | `7ad3527` | 2026-11-23 | 99 | `claude/mvp` + 1 commit de publicación congelada (`test/publication.test.ts`) |
| `Treoo/freebuff/T-A-002-contract` | `42edbfa` | 2026-11-16 | 23 | Contrato US-A-003: DTO, validadores, migración, ADR |

- `main` es ancestro de `claude/mvp`; `claude/mvp` está 9 commits por delante.
- El código no está fusionado en `main`. Solo vive en las ramas.
- `claude/mvp` y `codex/...` difieren en 5 archivos (+164 / −31). `codex/...` es un superconjunto.
- Estructura de `codex/...`: monorepo con `apps/api` (Fastify 5, Drizzle, Zod, rutas auth/academy/lessons/sessions/exercises/vocab/curriculum/assessments/calendar/progress/portal/students/people/groups/materials/ai/dashboard), `apps/web` (React, ~20 páginas), 4 migraciones SQL (`0000`–`0003`), 7 archivos de prueba (`api`, `v2`, `v3`, `enablers`, `ollama`, `openrouter`, `publication`), `Dockerfile`, `docker-compose.yml`, `deploy/publish.sh`, `docs/MVP-PLAN.md`.
- Existe `.env.example`. No se leyó su contenido.
- El estado de la rama de este chat (`freebuff/758e060afd2cb707e3697f97`) es igual a `main` (`fef4044`), sin cambios locales.
- La rama `claude/mvp` viene con su propio corte de alcance documentado en `docs/MVP-PLAN.md` (él mismo aclara que funciona no equivale a aceptación; QG-03 y DEC-04 están abiertos).

Estado de Treoo: **Implemented** (existe código en ramas), **Pending** de compilación y ejecución de pruebas en esta sesión. **Tested**: no verificado.

## 4. Estado de los entregables del handoff

| Entregable del handoff | Estado tras la verificación |
|---|---|
| Acta de Proyecto (DOC-01) a Roadmap (DOC-06) | Documented según el handoff; **no verificable** (Notion del proyecto no accesible) |
| EPIC-01 (20 HU), EPIC-02 (22 HU), EPIC-03 (17 HU) | Documented según el handoff; **no verificable** |
| EPIC-13 (HU-01..HU-11 documentadas, HU-12 redactada sin guardar) | No verificable; OPEN-15 y OPEN-16 siguen abiertos |
| EPIC-04..EPIC-12 (69 HUs preliminares US-31..US-99) | Documented según el handoff; no verificable |
| Diccionario de datos KB (1,617 líneas) y CSV / piloto Present Perfect | Documented; archivos no presentes en este espacio |
| Esquema y datos vivos de Airtable | Pending |
| Repositorio English-Learn | Pending (no accesible) |
| Código funcional del English Learning System | No se encontró en la fuente accesible |
| Código funcional de Treoo | Implemented en ramas; no ejecutado |
| Pruebas ejecutadas | Pending |
| Deployment | Pending en English Learning System. Treoo documenta Docker + Cloudflare Quick Tunnel y OCI ARM64 en su README; no ejecutado |

## 5. Discrepancias detectadas

| ID | Discrepancia | Evidencia |
|---|---|---|
| D-01 | El repositorio conectado (`treoo`) no es el repositorio del handoff (`English-Learn`) | README y árbol de `treoo`; `ls-remote` a English-Learn falla |
| D-02 | El código de Treoo no está en `main`; está solo en ramas | `git ls-tree main`: 2 archivos |
| D-03 | El handoff cita commit `ea073ae` en English-Learn; el SHA recuperable más reciente en treoo es `7ad3527` | `git ls-remote` |
| D-04 | El stack de Treoo contradice DEC-002, DEC-003 y DEC-008 | `docs/MVP-PLAN.md`, `apps/api/package.json` |
| D-05 | La página raíz del English Learning System no está compartida con la integración de Notion disponible | Búsqueda "English": 0 resultados |
| D-06 | El handoff pide auditoría de `D:\Projects\English Learn`; esa ruta no existe en esta sesión | Entorno de trabajo |

## 6. Decisiones abiertas del handoff (actualizadas)

| ID | Asunto | Estado 22-dic |
|---|---|---|
| OPEN-01 | Acceso al repositorio English-Learn | **Bloqueante.** Sin resolver |
| OPEN-02 | Estado real del código de English-Learn | Bloqueado por OPEN-01 |
| OPEN-03 | Frontend framework | Pendiente. Treoo usa React 18 + Vite + TS |
| OPEN-04 | Modelo NVIDIA | Pendiente. Treoo usa Ollama/OpenRouter |
| OPEN-05 | Contrato de API de IA | Pendiente |
| OPEN-06 | Base ID y esquema vivo de Airtable | Pendiente |
| OPEN-07 a OPEN-13 | Topics, versionado KB, mastery, performance, cobertura QA, muestreo, EPIC-03 HU-03 | Pendientes. Bloqueados por OPEN-01 y D-05 |
| OPEN-14 | EPIC-03 HU-02 duplicada | Pendiente; no verificable |
| OPEN-15 | EPIC-13 HU-12 sin guardar | Pendiente; no verificable |
| OPEN-16 | EPIC-13 HU-13..HU-18 | Pendiente |
| OPEN-17 | Audio en MVP | Pendiente |
| OPEN-18 | Mockups | Pendiente |
| OPEN-19 | Deployment | Pendiente |
| OPEN-20 | Framework de pruebas | Treoo usa Vitest; el English Learning System sigue pendiente |

## 7. Plan propuesto (se ejecuta solo tras la decisión de identidad)

Propuesta, no aprobada:

1. El PO confirma qué producto continúa y cuál es su repositorio y su página raíz de Notion.
2. Si continúa English Learning System: compartir la página raíz de Notion con la integración, dar acceso autorizado a Airtable y hacer disponible el repositorio `English-Learn` (o subir un bundle del directorio local). Repetir la Etapa 1 sobre esas fuentes.
3. Si continúa Treoo: cerrar la Etapa 1 contra Treoo (Notion "Treoo — Desarrollo del sistema" + ramas `claude/mvp` y `codex/...`), ejecutar `npm run typecheck` y `npm test` en la rama `codex/...`, fusionar a `main` con aprobación del PO y aplicar los Quality Gates G1–G6 del handoff.
4. Después, completar EPIC-13 HU-13..HU-18 (Etapa 2) y preparar la fundación técnica (Etapa 3) y el desarrollo incremental (Etapa 4).

No se ejecutó ningún paso de este plan.

## 8. Preguntas bloqueantes

- P-01: ¿El proyecto que continúa es English Learning System, Treoo, o los dos como productos separados?
- P-02: Si continúa English Learning System, ¿dónde está hoy el código: el repositorio `English-Learn`, el directorio `D:\Projects\English Learn`, u otro?
- P-03: ¿Puede compartirse la página raíz de English Learning System (y sus épicas) con la integración de Notion "Notion de Ivan"?
- P-04: Si continúa Treoo, ¿se autoriza fusionar `codex/oci-demo-release-20261123` (o `claude/mvp`) en `main`?
- P-05: Para Airtable, ¿se entrega la URL de la base o se conecta la integración?

## 9. Addendum (22 de diciembre de 2026) — Airtable reemplazado por PostgreSQL

El PO instruyó reemplazar Airtable por PostgreSQL como base maestra de la Knowledge Base. Ver [DEC-004 — Knowledge Base maestra en PostgreSQL](DEC-004-KB-POSTGRESQL.md).

- OPEN-06 (Base ID y esquema vivo de Airtable) deja de ser un bloqueo: la base maestra estará en PostgreSQL.
- La KB se alineó con el stack de Treoo en la rama `codex/oci-demo-release-20261123`: PostgreSQL 16, Drizzle ORM y migraciones Drizzle. Ver [guía de la Knowledge Base](../../docs/KNOWLEDGE-BASE.md).
- La KB vive en el esquema `kb` de la base `treoo` (migración `apps/api/drizzle/0004_kb_schema.sql`), separada del esquema de la aplicación `treoo`. Se eliminaron `db/docker-compose.yml` y `db/.env.example`; la única configuración de base es la de Treoo (`docker-compose.yml` y `.env.example`).
- El esquema se validó el 22 de diciembre de 2026 sobre **PostgreSQL 16.16 real** (instancia temporal con `initdb` y `pg_ctl`): 5 migraciones Drizzle `0000`–`0004`, 14 tablas en `kb` (solo las del handoff §7.2), una columna `code` por tabla, 0 llaves foráneas, 14 CHECK de prefijo, 0 triggers, rechazo de prefijos inválidos (`23514`) y la suite completa de `apps/api` con 59 de 59 pruebas en 8 archivos. La KB no tiene seed de datos de ejemplo. Detalle en [docs/KNOWLEDGE-BASE.md](../../docs/KNOWLEDGE-BASE.md).
- Se retiraron los campos, las 3 tablas de enlace M:N y los triggers que se habían añadido sin el diccionario de datos. Quedan como propuesta explícita en [docs/KNOWLEDGE-BASE.md](../../docs/KNOWLEDGE-BASE.md), sin implementar y sin obligación de modelo, hasta recibir el diccionario y los CSV.
- `docker compose up` no se ejecutó: la sesión no tiene Docker ni permisos de root. `docker compose config` (v5.8.1) validó `docker-compose.yml` con código 0. La imagen `postgres:16-alpine` existe en Docker Hub. Queda pendiente la prueba en una máquina con Docker.
- Sigue pendiente recibir el diccionario de datos y los CSV para reconciliar campos y tipos.
- Preguntas P-01 a P-04 siguen abiertas. P-05 queda sin efecto.
