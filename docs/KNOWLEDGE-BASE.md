# Knowledge Base (PostgreSQL) — alineada con el stack de Treoo

Estado: **esquema mínimo**. Solo incluye lo que confirma el HANDOFF MASTER
v1.0 (§7.2): las 14 entidades, su prefijo y su finalidad. Todo lo demás es una
**propuesta explícita** que no se implementa hasta recibir el diccionario de
datos y los CSV. Ver [DEC-004](project-management/DEC-004-KB-POSTGRESQL.md).

La Knowledge Base maestra usa el mismo stack que Treoo: **PostgreSQL 16 +
Drizzle ORM + migraciones Drizzle**.

## Decisión de alineación

La KB no tiene configuración de base propia. Usa la única configuración del
repositorio:

- `docker-compose.yml` (servicio `db`, `postgres:16-alpine`, base `treoo`)
- `.env.example` → `.env` (`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`,
  `DATABASE_URL`)

La KB vive en el **esquema `kb`** de la misma base `treoo`, con su propia
migración Drizzle. El esquema `treoo` guarda los datos de la aplicación y de
los estudiantes; el esquema `kb` guarda solo contenido lingüístico.

Límites entre los dos esquemas:

- Las tablas `kb.*` no tienen `academy_id` ni datos de estudiantes (DEC-006).
- El esquema `treoo` no tiene llaves foráneas hacia `kb`.
- La KB no se expone a estudiantes hasta que exista una tarea aprobada.

Si el PO decide que English Learning System es un producto separado (P-01), se
mueve el esquema `kb` a su propia base o servidor. El esquema y la migración no
cambian; solo cambia la cadena de conexión.

## Qué confirma el handoff (implementado)

HANDOFF MASTER v1.0, §7.2 «Modelo conceptual de datos»: 14 entidades, con
prefijo y finalidad. También confirma que las relaciones M:N de Topics existen
solo en concepto y que las tablas físicas de Topics no están aprobadas (§7.4,
OPEN-07).

| Entidad del handoff | Tabla en `kb` | Prefijo | Finalidad | Código de ejemplo |
|---|---|---|---|---|
| KB_Concepts | `concepts` | `CON` | Conceptos lingüísticos | `CON-001` |
| KB_Senses | `senses` | `SEN` | Sentidos y usos | `SEN-001` |
| KB_GrammarRules | `grammar_rules` | `GRM` | Reglas gramaticales | `GRM-001` |
| KB_Tenses | `tenses` | `TEN` | Tiempos verbales | `TEN-001` |
| KB_RuleTenses | `rule_tenses` | `RTN` | Aplicabilidad de reglas por tiempo verbal | `RTN-001` |
| KB_Structures | `structures` | `STR` | Estructuras lingüísticas | `STR-001` |
| KB_StructureSlots | `structure_slots` | `SSL` | Componentes de estructuras | `SSL-001` |
| KB_WordForms | `word_forms` | `WFM` | Formas de palabras | `WFM-001` |
| KB_Expressions | `expressions` | `EXP` | Expresiones lingüísticas | `EXP-001` |
| KB_Collocations | `collocations` | `COL` | Colocaciones | `COL-001` |
| KB_Contexts | `contexts` | `CTX` | Contextos de uso | `CTX-001` |
| KB_Examples | `examples` | `EXM` | Ejemplos lingüísticos | `EXM-001` |
| KB_ErrorPatterns | `error_patterns` | `ERR` | Patrones de error | `ERR-001` |
| KB_LearningPatterns | `learning_patterns` | `LRN` | Patrones de aprendizaje | `LRN-001` |

**Esquema actual (migración `0004_kb_schema.sql`):** cada una de las 14 tablas
tiene **solo** la columna `code text PRIMARY KEY` con un CHECK de prefijo
(`code LIKE 'CON-_%'`, etc.; exige al menos un carácter después del prefijo).
No hay más columnas, llaves foráneas, tablas de
enlace, índices ni triggers. Es lo único que el handoff confirma.

## Propuesta explícita (NO implementada, NO obliga)

El handoff no define columnas ni relaciones físicas. Las épicas EPIC-02 HU-17
(«Mantener relaciones entre elementos»), HU-19 («Gestionar procedencia y
validación») y HU-22 («Validar integridad y consistencia») confirman esas
capacidades, pero no sus campos. El siguiente diseño es una **propuesta v0.1**
para discutir con el diccionario de datos (1,617 líneas; no disponible en esta
sesión). No debe tratarse como modelo obligatorio hasta que el PO lo apruebe.

Campos candidatos por tabla:

| Propuesta | Motivo | Estado |
|---|---|---|
| `title`, `description` | Nombre y texto legible de cada entidad | Propuesta; nombres y tipos sin confirmar |
| `cefr_level` en `concepts` y `tenses` | Nivel MCER (B2, C1, C2) | Propuesta; el handoff lo menciona como parte del análisis, no como campo de KB |
| `status` (`draft`, `in_review`, `approved`, `deprecated`) | Validación editorial (HU-19) | Propuesta |
| `provenance`, `validated_at` | Procedencia y validación (HU-19) | Propuesta; los nombres de campo no están confirmados |
| `attributes jsonb` | Guardar campos sin mapear hasta tener el diccionario | Propuesta; no debe ser el destino final |
| `created_at`, `updated_at` + trigger `set_updated_at` | Fechas de fila | Propuesta |
| `text` en `examples`, `template` en `structures`, `lemma`/`form_type`/`form_text` en `word_forms`, `position`/`label`/`slot_type`/`is_required` en `structure_slots`, `notes` en `rule_tenses` | Campos específicos por entidad | Propuesta; sin diccionario |
| Llaves foráneas: `senses.concept_code`; `grammar_rules.concept_code`; `structures.concept_code`, `structures.tense_code`; `examples.context_code`, `examples.sense_code`, `examples.structure_code`, `examples.tense_code`; `word_forms.sense_code`; `error_patterns.concept_code`; `learning_patterns.concept_code`; `rule_tenses.rule_code`, `rule_tenses.tense_code`; `structure_slots.structure_code` | Relaciones entre elementos (HU-17) | Propuesta; nombres de columna y reglas de borrado sin confirmar |
| Tablas de enlace M:N `concept_contexts`, `expression_contexts`, `collocation_contexts` | Relaciones M:N entre elementos (HU-17) | Propuesta; no están en el handoff ni en el diccionario disponible |
| Tablas de Topics (`topics`, `topic_items`, `topic_concepts`) | Agrupación reutilizable (HU-13) | Bloqueado por OPEN-07; no aprobado (§7.4) |
| Formato estricto del código (`^CON-[A-Za-z0-9_-]+$`) | Validar el sufijo del código | Propuesta; el handoff solo confirma el prefijo |

Origen de los campos retirados: la versión anterior del esquema incluía esas
columnas, las 3 tablas de enlace y triggers sin diccionario de datos. Se
retiraron el 22 de diciembre de 2026 para no crear falsas obligaciones de
modelo. Se añadirán con una migración `0005` solo si el diccionario y el PO los
confirman.

## Archivos

| Archivo | Uso |
|---|---|
| `apps/api/src/db/kb-schema.ts` | Definición Drizzle del esquema `kb` (14 tablas, solo `code`). Se reexporta desde `schema.ts`. |
| `apps/api/drizzle/0004_kb_schema.sql` | Migración Drizzle: crea el esquema y las 14 tablas con su CHECK de prefijo. |

## Uso

```bash
cp .env.example .env                      # definir POSTGRES_PASSWORD
docker compose up -d db                   # PostgreSQL 16
npm run db:migrate -w apps/api            # aplica 0000..0004
```

Prueba rápida:

```bash
docker compose exec db psql -U treoo -d treoo \
  -c "SELECT code FROM kb.examples ORDER BY code;"
```

La KB no tiene seed: las tablas solo se llenan con datos confirmados (CSV y
diccionario). La prueba de esquema inserta y borra sus propios códigos.

## Verificación hecha

### PostgreSQL 16 real (22 de diciembre de 2026)

Se usaron binarios oficiales de **PostgreSQL 16.16 para Linux x86_64**
(`@embedded-postgres/linux-x64@16.16.0-beta.19`). La instancia se creó con
`initdb` y `pg_ctl` en un directorio temporal (puerto `55434`, usuario
`postgres`, base `treoo_test`, autenticación `trust`). `SELECT version()`
respondió: `PostgreSQL 16.16 on x86_64-pc-linux-gnu, compiled by gcc (Ubuntu
7.5.0-3ubuntu1~18.04) 7.5.0, 64-bit`.

| Comprobación | Resultado |
|---|---|
| `npm run db:migrate -w apps/api` | Salida `Migrations applied.`, código 0. Se aplicaron 5 migraciones (`0000`–`0004`). |
| Esquemas creados | `kb, treoo` |
| Tablas `kb` | 14 (solo las del handoff; ninguna tabla de enlace) |
| Columnas `kb` | 14 (solo `code` en cada tabla) |
| Prueba dedicada `apps/api/test/kb-schema.test.ts` | 3 de 3 pruebas pasan: 14 tablas del handoff, solo `code`, prefijos inválidos rechazados con `23514` |
| Llaves foráneas `kb` | 0 |
| CHECK de prefijo `kb` | 14 (uno por tabla; `information_schema` cuenta 28 CHECK porque incluye el NOT NULL de `code`) |
| Triggers `kb` | 0 |
| Código con prefijo inválido en `concepts` (`BAD-001`) | Rechazado con `23514` |
| Prefijo de otra tabla en `senses` (`CON-001`) | Rechazado con `23514` |
| Código vacío en `contexts` (`''`) | Rechazado con `23514` |
| Columnas `academy_id` en `kb` | 0 |
| `npm run typecheck` | Código 0, sin errores |
| `npm test -w apps/api` (suite completa, PostgreSQL 16.16 temporal) | 8 archivos y 59 pruebas pasan: `api` 22, `enablers` 7, `v3` 8, `publication` 5, `v2` 6, `kb-schema` 3, `openrouter` 5, `ollama` 3. Incluye borrar y volver a aplicar `kb` y `treoo`. |

### Docker Compose (22 de diciembre de 2026)

| Comprobación | Resultado |
|---|---|
| `docker --version` / `docker compose version` | No disponible: `docker: command not found`. La sesión no tiene Docker, Podman ni permisos de root. |
| `docker compose up -d db` | **No ejecutado.** No hay daemon de Docker en este entorno. |
| `docker compose --env-file <temporal> -f docker-compose.yml config` con Docker Compose v5.8.1 | Código 0. El archivo es válido. Resolvió `DATABASE_URL: postgres://treoo:test-only@db:5432/treoo`, `image: postgres:16-alpine`, `image: treoo:latest`, el healthcheck `pg_isready` y las variables `POSTGRES_*`. |
| Imagen `postgres:16-alpine` en Docker Hub | Manifiesto disponible (HTTP 200). |

Falta probar en una máquina con Docker: `docker compose up -d --build`, la
migración y el seed dentro del contenedor `app`, y la conexión `app` → `db`.
El compose no se modificó.

## Pendientes

1. Recibir `Knowledge_Base_Airtable_Data_Dictionary.md` y los CSV para
   reconciliar columnas, tipos, nombres y relaciones reales. Ajustar con una
   migración `0005`.
2. Definir el mapeo de IDs de Airtable a los códigos con prefijo.
3. Decidir la implementación física de Topics (OPEN-07).
4. Actualizar EPIC-02 HU-21 para que la fuente maestra sea PostgreSQL.
5. Decidir el alojamiento definitivo (la misma base de Treoo u otra) y el acceso.
