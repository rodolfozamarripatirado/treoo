# Publicar Treoo en el plan gratuito de Cloudflare

Guía para publicar la demo de Treoo en internet con el **plan gratuito de Cloudflare**, sin cambiar el código de la app.

**Cómo funciona:** Treoo sigue corriendo en una máquina con Docker (la app y PostgreSQL en contenedores). Cloudflare solo pone la entrada pública HTTPS con un túnel (`cloudflared`). No se usa Workers ni Pages: el plan gratuito de Cloudflare se usa para el túnel, y el costo es 0.

> La demo usa **datos ficticios**. Con `AI_MODE=mock` las respuestas de la IA son simuladas y la interfaz lo indica.

**Dos formas de publicar:**

| Forma | URL | Necesita dominio | Cuándo usarla |
|---|---|---|---|
| Quick Tunnel | `https://…trycloudflare.com` (aleatoria) | No | Pruebas rápidas. La URL cambia cada vez que se recrea el túnel |
| Túnel con nombre | La que elijas, p. ej. `https://treoo.tudominio.com` (fija) | Sí, con DNS en Cloudflare | Demos más largas y estable |

---

## 1. Requisitos

- Una máquina con **Docker** y **Docker Compose v2**. Sirve una VM Linux (por ejemplo, OCI ARM64), o Docker Desktop en Windows o macOS.
- El repositorio de Treoo en esa máquina.
- Salida a internet por HTTPS (puerto 443) desde la máquina.
- **Quick Tunnel:** nada más.
- **Túnel con nombre:** un dominio (o subdominio) dado de alta en la misma cuenta de Cloudflare. El plan gratuito de Cloudflare incluye DNS y túneles.

## 2. Preparar `.env` (en la máquina con Docker)

```bash
cp .env.example .env
```

Edita `.env` y deja al menos estos valores:

```dotenv
POSTGRES_DB=treoo
POSTGRES_USER=treoo
POSTGRES_PASSWORD=<una contraseña real, no change-me>
APP_PORT=127.0.0.1:3000
AI_MODE=mock
COOKIE_SECURE=auto
```

- `AI_MODE=mock`: IA simulada y etiquetada. No llama a Ollama ni a OpenRouter, y no hace falta ninguna clave.
- `COOKIE_SECURE=auto`: con la URL HTTPS del túnel, la app marca la cookie de sesión como `Secure` sola (la app ya confía en el proxy; Cloudflare envía `X-Forwarded-Proto: https`).
- `APP_URL=` es opcional y solo se usa con OpenRouter. Con `mock` déjalo vacío.

No subas `.env` al repositorio.

## 3. Levantar Treoo con Docker Compose

```bash
docker compose up -d --build
```

Esto construye la imagen y arranca `db` (PostgreSQL 16) y `app`. La app aplica las migraciones al arrancar.

Cargar los datos de demo (ficticios; no duplica si ya están):

```bash
docker compose exec app node apps/api/dist/db/seed.js
```

Comprobar que responde en local:

```bash
curl http://localhost:3000/api/health
docker compose ps
```

Para ver registros: `docker compose logs -f app`.

En este punto Treoo funciona solo en la máquina (`http://localhost:3000`). Para abrirla a internet, elige una de las dos opciones.

## 4. Opción A: Quick Tunnel (sin dominio)

### Con el script incluido

```bash
PUBLIC_DEMO=yes ./deploy/publish.sh
```

El script construye y arranca `db` y `app`, espera a que la app esté sana, carga los datos de demo, abre el túnel y muestra la URL `https://….trycloudflare.com`. Con `AI_MODE=mock` en `.env` no arranca Ollama.

El script exige que `POSTGRES_PASSWORD` no sea `change-me`.

### A mano, con Docker Compose

El archivo `docker-compose.yml` ya trae el servicio `tunnel` (perfil `tunnel`, imagen `cloudflare/cloudflared`) que apunta a `http://app:3000`:

```bash
docker compose --profile tunnel up -d tunnel
docker compose logs tunnel | grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -1
```

Abre la URL impresa en el navegador. Si ya ejecutaste `./deploy/publish.sh`, el túnel ya está arriba y no hace falta repetir este paso.

**Importante:** la URL es temporal y cambia cuando se recrea el contenedor `tunnel`. No requiere cuenta ni token de Cloudflare.

Para apagar y cerrar la URL:

```bash
docker compose --profile tunnel down
```

Los volúmenes (`pgdata` con la base y `uploads` con archivos) se conservan. `down -v` los borra.

## 5. Opción B: túnel con nombre (con dominio en Cloudflare)

Da una URL fija, por ejemplo `https://treoo.tudominio.com`. Requiere que el dominio esté en tu cuenta de Cloudflare (con los servidores de nombres de Cloudflare).

El conector `cloudflared` debe correr **en la misma red de Docker** que `app`, porque el servicio de origen se llama `http://app:3000` (no `localhost`).

### 5.1 Crear el túnel en el panel de Cloudflare

1. Entra en el panel de Cloudflare y ve a **Zero Trust → Networks → Tunnels**.
2. Pulsa **Create a tunnel** → tipo **Cloudflared** → ponle un nombre (p. ej. `treoo-demo`).
3. Elige **Docker** como entorno. Copia el comando que muestra el panel; lleva el token del túnel.
4. En **Public hostname**, añade:
   - Subdomain: `treoo`
   - Domain: `tudominio.com`
   - Service: `HTTP` → `app:3000`
   (Debe ser `app:3000`, no `localhost:3000`.)
5. Guarda.

### 5.2 Arrancar el conector con Docker

Pon el token en `.env` (no en un archivo que se suba al repositorio) para no escribirlo en el historial de la terminal:

```dotenv
CLOUDFLARE_TUNNEL_TOKEN=<token que muestra el panel>
```

Averigua la red que creó Compose para el proyecto (normalmente `<carpeta>_default`, p. ej. `treoo_default`):

```bash
docker network ls
```

Levanta `db` y `app` (si no lo están) y arranca el conector en esa red:

```bash
docker compose up -d --build
set -a; . ./.env; set +a
docker run -d --name treoo-tunnel --restart unless-stopped \
  --network treoo_default \
  cloudflare/cloudflared:latest tunnel --no-autoupdate run --token "$CLOUDFLARE_TUNNEL_TOKEN"
```

Sustituye `treoo_default` por el nombre real de tu red. El conector aparece en el panel como activo.

### 5.3 Verificar

```bash
docker logs treoo-tunnel
curl -I https://treoo.tudominio.com/api/health
```

Abre `https://treoo.tudominio.com`. Los datos de demo se cargan igual que en la opción A (`docker compose exec app node apps/api/dist/db/seed.js`).

### 5.4 Detener

```bash
docker rm -f treoo-tunnel
```

Para quitar la URL pública también puedes borrar o desactivar el túnel en el panel de Cloudflare, o borrar su public hostname. La app y la base siguen en la máquina.

### Alternativa con la CLI de `cloudflared`

Si prefieres configurar el túnel por línea de comandos:

```bash
cloudflared tunnel login                         # abre el navegador y guarda cert.pem
cloudflared tunnel create treoo-demo             # crea el túnel y su archivo de credenciales
cloudflared tunnel route dns treoo-demo treoo.tudominio.com
cloudflared tunnel run --url http://localhost:3000 treoo-demo
```

Esta variante publica el puerto local `3000` de la máquina (`APP_PORT`). No uses el `config.yml` con `localhost` dentro del contenedor: dentro de la red de Compose el servicio es `app:3000`.

## 6. Comprobación de la demo

1. Abre la URL pública (la de `trycloudflare.com` o la de tu dominio).
2. Entra con una cuenta de demo (contraseña `Treoo-demo-2026`, ver `README.md`): p. ej. `ana@northbridge.demo` (profesora) u `olivia@northbridge.demo` (admin).
3. Genera una propuesta de lección con IA: debe aparecer marcada como simulada. Eso confirma `AI_MODE=mock`.
4. Recarga la página: la sesión debe seguir activa con HTTPS (cookie `Secure`).

## 7. Límites y seguridad

- **La máquina debe estar encendida.** Cloudflare solo reenvía el tráfico; la app y PostgreSQL corren en tu máquina con Docker. Si se apaga, la URL deja de responder.
- **La URL pública no tiene control de acceso.** Cualquiera que la tenga ve la pantalla de login. Las cuentas de demo y su contraseña son públicas en `README.md`. Úsala solo para pruebas con datos ficticios.
- **Quick Tunnel es para pruebas cortas.** La URL cambia al recrear el túnel. Para una demo estable o comercial, usa el túnel con nombre y un dominio, y más adelante añade control de acceso (por ejemplo, Cloudflare Access) y copias de seguridad del volumen `pgdata`.
- **No hay costo de Cloudflare en esta configuración.** El plan gratuito cubre los túneles y el DNS. No se necesita Workers, Pages ni Hyperdrive.
- **No guardes el token del túnel** en el repositorio ni en capturas. Vive en `.env` o en una variable de entorno.

## 8. Problemas comunes

| Síntoma | Qué revisar |
|---|---|
| `docker: command not found` | Docker no está instalado o la terminal no lo encuentra. Instala Docker en la máquina anfitriona |
| El script dice que falta `.env` o que `POSTGRES_PASSWORD` es `change-me` | Completa `.env` con una contraseña real |
| La app no queda sana | `docker compose logs app`; revisa `POSTGRES_PASSWORD` y espacio en disco |
| El túnel no imprime URL | `docker compose logs tunnel`; comprueba salida HTTPS a internet y que `app` esté sana |
| `cloudflared` del túnel con nombre no conecta | El token debe ser el del túnel; el hostname público debe apuntar a `http://app:3000` y el conector debe estar en la red de Compose |
| Error 502/530 en la URL del dominio | El conector no está en la red de Compose, la app está caída o el hostname apunta a `localhost:3000` |
| La URL `trycloudflare.com` dejó de funcionar | El contenedor `tunnel` se recreó y la URL cambió. Vuelve a leer la URL o usa túnel con nombre |

---

**Alcance de esta guía:** está basada en `docker-compose.yml`, `deploy/publish.sh`, `.env.example`, `Dockerfile` y la documentación de Cloudflare. No se ejecutó `docker compose up` ni un túnel real al escribirla porque el entorno de documentación no tiene Docker; verifica los pasos en la máquina anfitriona.
