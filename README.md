# Treoo

Plataforma SaaS para academias de inglés presencial: preparación de clases con IA y control docente, aula digital, historial por fecha y por tema, y portal del alumno.

> Documentación canónica de producto: Notion → *Treoo — Desarrollo del sistema*. Alcance de esta versión: [`docs/MVP-PLAN.md`](docs/MVP-PLAN.md).
> La interfaz está completamente en inglés por decisión del propietario. Solo se usan **datos ficticios**.

## Qué incluye el MVP

| Área | Qué se puede hacer |
|---|---|
| Acceso | Login con usuario y contraseña (Argon2id y sesión de servidor en cookie HttpOnly), roles `admin` / `teacher` / `student` y una persona con varias academias. El aislamiento entre academias se deriva siempre de la sesión. |
| Preparación (corte A) | Subir una foto, un archivo PDF, Word (.docx o .doc) o Markdown, o pegar texto; conservar el original; extraer el texto (IA de visión para la foto, lectura directa del archivo para lo demás) y revisarlo; explicar qué quiere para la clase y pedir una propuesta de lección con IA (incluye pautas para el profesor: guion, preparación, pizarra, preguntas, dificultades y tarea) o crearla a mano; editar actividades con tiempos opcionales y fraccionarios; guardar, reabrir y previsualizar lo guardado. Cuando hay conflicto entre pestañas responde 409 y no sobrescribe en silencio. Los reintentos son idempotentes. |
| Aula (corte B) | Modo clase a pantalla completa con temporizador por actividad, +1 min y pizarra para dibujar. Al cerrar se registran notas compartidas y privadas. |
| Operación | Grupos, matrículas, clases programadas y asistencia. |
| Práctica | Ejercicios de opción única, verdadero/falso y respuesta corta. Se asignan a un grupo, con autocorrección en las preguntas cerradas, hasta 3 intentos, y nota y feedback del docente. |
| **Práctica con IA (alumno)** | El alumno escribe en lenguaje natural el tema que quiere practicar y la IA genera 100 ejercicios en 5 etapas: B1 con opciones, B1 de huecos, B2 de huecos, C1 para construir frases y C2 para crear frases completas. Las respuestas cerradas se corrigen solas y las escritas las evalúa la IA con feedback. El registro del alumno agrupa los resultados por habilidad y mantiene el ranking de fortalezas y debilidades, más un resumen final de la IA. El profesor ve ese ranking en la ficha del alumno. |
| Alumno | *My classes* por fecha o por tema (solo lo publicado), tareas e historial, y *My progress*. |
| Seguimiento | Asistencia y resultados por grupo, por alumno y por tema. |
| **v2: Today** | Pantalla de inicio del profesor: clases de hoy y de la semana, respuestas por corregir, alumnos con faltas o notas bajas, clases impartidas sin publicar y borradores. |
| **v2: herramientas de aula** | En el modo clase: elegir un alumno al azar (sin repetir hasta que hayan salido todos), hacer parejas o grupos de 3 o 4 con los presentes y pasar lista en la proyección. |
| **v2: vocabulario** | Vocabulario clave por lección, con sugerencias de la IA que elige el profesor. *Vocabulary Lab* para el alumno con tarjetas y repaso espaciado (Leitner). |
| **v2: ficha del alumno** | Asistencia, resultados por tema, respuestas recientes y notas privadas del profesor, que el alumno nunca ve. |
| **v3: currículo** | Niveles, unidades y temas con objetivos (cada academia el suyo). Las lecciones se vinculan a un tema y cada grupo ve su cobertura curricular. |
| **v3: evaluaciones** | Punto de partida, checkpoints y evaluación final por habilidad (reading, listening, speaking, writing, grammar), con progreso respecto al inicio y CEFR estimado (nunca oficial). El profesor decide si el alumno la ve. |
| **v3: ejercicios de huecos** | Gap fill con `{{respuesta}}` y alternativas `{{Have\|Has}}`. Se corrige por hueco y el alumno no ve las respuestas hasta que contesta. |
| **v3: alumno** | *Review mistakes* (repasar errores con clave y feedback), *Library* (fichas que el profesor comparte), *Calendar* (clases, entregas, festivos y eventos con inscripción y plazas) y objetivos personales. |
| **v3: academia** | Sedes, calendario con festivos, eventos y evaluaciones, filtros de progreso por sede o profesor e informe mensual de alumnos activos con CSV. **La regla del informe es una propuesta: DEC-04 sigue sin cerrar.** |
| **Enablers (EXT-T01 mínimo, modelo de tiempo, versionado curricular)** | **Publicar congela** el contenido de la lección: editarla después no cambia lo que ven los alumnos hasta que el profesor pulsa *Update what students see*. Los **ejercicios ya contestados quedan bloqueados**, y para cambiarlos se crea una versión nueva. Hay **hora de inicio y fin, aulas y zona horaria** de academia, con aviso de **choque** de profesor, aula o grupo (intervalos semiabiertos) que se puede confirmar, y clases **canceladas** con motivo. La **asistencia** se calcula como (present + late) / (present + late + absent): *excused* y canceladas no cuentan. El **currículo archiva** en lugar de borrar, marca temas *Required* y publica **versiones inmutables**; cada grupo sigue la versión asignada. |
| **v2: reutilizar e imprimir** | Duplicar una lección completa como borrador nuevo e imprimir una hoja de trabajo con la clave de respuestas en una página aparte. |

Publicar es una acción separada de guardar: preparar o guardar una lección nunca la hace visible a los alumnos.

## Arranque rápido (Docker, VM OCI ARM64)

```bash
cp .env.example .env                       # define POSTGRES_PASSWORD
docker compose up -d --build               # app + PostgreSQL (IA simulada)
docker compose exec app node apps/api/dist/db/seed.js   # datos de demo
# abrir http://<host>:3000
```

Con IA real (Ollama en la misma VM):

```bash
# en .env: AI_MODE=ollama
docker compose --profile ai up -d --build
docker compose exec ollama ollama pull qwen3:8b
docker compose exec ollama ollama pull qwen3-vl:4b-instruct
```

**Publicar con una URL pública de Cloudflare** (sin dominio ni token): `PUBLIC_DEMO=yes ./deploy/publish.sh` construye, migra, carga la demo, abre un Quick Tunnel e imprime la URL `https://….trycloudflare.com`. La URL cambia si se recrea el túnel.

Guía completa del plan gratuito de Cloudflare (Docker Compose, Quick Tunnel, túnel con nombre si hay dominio y `AI_MODE=mock`): [`docs/DEPLOY-CLOUDFLARE.md`](docs/DEPLOY-CLOUDFLARE.md).

Si Ollama ya corre fuera de compose, apunta `OLLAMA_URL` a él y no actives el perfil `ai`. Para publicarla con Cloudflare Quick Tunnel: `cloudflared tunnel --url http://localhost:3000`. Con HTTPS, la cookie se marca como `Secure` automáticamente.

**Cuentas de demo** (contraseña `Treoo-demo-2026`):

| Cuenta | Rol |
|---|---|
| `ana@northbridge.demo` | Profesora en las dos academias |
| `alex@northbridge.demo` | Profesor (otro grupo) |
| `olivia@northbridge.demo` | Admin de Northbridge |
| `sam@northbridge.demo` y `lucia@`, `tomas@`, `mei@` | Alumnos |
| `bruno@westport.demo`, `noah@westport.demo` | Segunda academia (prueba de aislamiento) |

## Modos de IA (`AI_MODE`)

- `manual`: IA desactivada. Todo el recorrido funciona a mano.
- `mock`: respuestas **simuladas** y etiquetadas en la interfaz. Sirven para demostrar el flujo, no para medir calidad.
- `openrouter`: inferencia real vía [OpenRouter](https://openrouter.ai). El modelo por defecto es `qwen/qwen3-vl-30b-a3b-instruct` para la foto y la lección, y se cambia con `OPENROUTER_TEXT_MODEL` / `OPENROUTER_VISION_MODEL`. Pide salidas con JSON Schema estricto: si el modelo no lo admite, reintenta pidiendo solo JSON y siempre valida la respuesta. Envía `data_collection: deny` para que los proveedores no guarden ni entrenen con los prompts. La clave vive solo en el servidor (`OPENROUTER_API_KEY` en `.env`).
- `api`: inferencia real con **una API principal y otra de respaldo**. Si la principal falla, tarda demasiado, llega a su límite o responde algo que no sirve, la misma petición va a la de respaldo; si fallan las dos, la app lo dice y se sigue a mano. Variables: `AI_PRIMARY_PROVIDER`, `AI_PRIMARY_API_KEY`, `AI_PRIMARY_MODEL` y las mismas con `AI_BACKUP_` (detalles en `.env.example`). Los nombres de alumnos y profesores del grupo, los correos, los enlaces y los teléfonos se cambian por marcas (`Person_1`) antes de salir. No se detectan los nombres de personas que no están en Treoo ni los que aparezcan en una foto. Para comprobar las dos: `docker compose exec app node apps/api/dist/ai/check.js`.
- `ollama`: inferencia real con `qwen3-vl:4b-instruct` (extracción desde foto) y `qwen3:8b` (propuesta de lección con JSON Schema). Si falla, la app avisa y sigue en modo manual.

### Probar OpenRouter

```bash
# en .env: AI_MODE=openrouter y OPENROUTER_API_KEY=sk-or-...
npm run ai:check -w apps/api          # comprueba la clave y el crédito; mide un borrador de lección y el vocabulario
docker compose up -d                  # o reinicia la app para usarlo en la interfaz
```

## Desarrollo local

```bash
npm install
# PostgreSQL 16 local con una base "treoo" (usuario y contraseña treoo/treoo)
npm run db:migrate && npm run db:seed
npm run dev -w apps/api      # API en :3000 (migra al arrancar)
npm run dev -w apps/web      # Vite en :5173, con proxy a /api
npm test                     # 66 tests de integración contra PostgreSQL real (base treoo_test)
```

## Arquitectura

```
apps/api   Fastify 5 + Drizzle ORM + pg + Zod, TypeScript estricto
  src/routes     auth, people, groups, materials, lessons, ai, sessions, exercises, portal, progress
  src/ai         adaptador manual / mock / ollama (el frontend nunca habla con el proveedor)
  drizzle/       migraciones SQL (esquema "treoo"; CREATE SCHEMA IF NOT EXISTS)
apps/web   React 18 + Vite, sin librería de UI; fuentes autoalojadas (funciona sin internet)
```

En producción un solo contenedor sirve la API y el frontend. PostgreSQL y Ollama van en servicios aparte, y los archivos se guardan en el volumen `/data`.

## Documentos legales

- Textos en inglés y español en `apps/api/src/legal/documents.ts`; se leen en `/legal` y cada persona firma los suyos en `/documents`. Son **borradores pendientes de revisión por un abogado**.
- Los datos de la empresa van en las variables `LEGAL_*` de `.env.example`. Con alguna vacía, o sin `LEGAL_IN_FORCE=true`, siguen siendo borradores y firmar es voluntario. En vigor, cada persona con cuenta real firma antes de entrar; la prueba sin contraseña nunca lo exige.
- Si cambia el sentido de un texto, cambiar su `version`: así se vuelve a pedir la firma.

## Estado y límites

- Rama `claude/mvp`: implementación funcional del plan con tests de API y recorrido E2E en navegador. Requiere la revisión del PO, Datos y Arquitectura antes de declararla aceptada.
- No se probó la calidad de Ollama con hojas reales: el adaptador está verificado contra un servidor simulado, falta medir sobre la VM.
- La imagen Docker no se construyó en este entorno (Docker Hub bloqueado). Sí se verificó el mismo build de producción ejecutado desde `dist`.
- Fuera de esta versión: cobro y suscripciones (solo hay informe de alumnos activos), portabilidad de kardex (propuesta), IPA y audio de pronunciación (pendiente de elegir fuente y licencia), pizarra colaborativa multiusuario, recordatorios por email o push y portal de tutores (excluido).
