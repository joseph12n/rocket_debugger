# rocket_debugger

Suite open-source para depurar, inspeccionar y editar flujos de **Rocketbot RPA** (`robot.db`) con agentes IA y un visualizador interactivo.

Combina tres capas complementarias en un solo repositorio:

1. **Paquete único nativo en Rust (`desktop/`, Tauri v2 + React + TypeScript + Tailwind v4)**: **un solo ejecutable** (`rocket_debugger.exe` — instalador NSIS o portable, sin Node ni binarios separados) que incluye **App Desktop + Servidor MCP + CLI**:
   - **Doble clic** o `rocket_debugger.exe <archivo.db>` → abre la interfaz gráfica de 3 zonas (selector nativo de `.db`, subrobots inline, errores vivos por snapshot, 18 reglas de lint agrupadas, diff entre versiones, paleta `Ctrl+K`, recarga automática, tema carbón oscuro / papel claro y prompts `.md` redactados).
   - **`rocket_debugger.exe mcp [--http 8765]`** → inicia el servidor MCP por `stdio` (para Antigravity, Claude Desktop, Cursor) o HTTP loopback.
   - **`rocket_debugger.exe list | pack | review | watch | dbs ...`** → ejecuta todo el CLI de análisis y context packs (~2k tokens).
2. **Motor de depuración en Rust (`crates/`)**: lee `robot.db` en solo-lectura, atribuye errores de logs al snapshot que estaba vivo cuando ocurrieron, redacta credenciales/rutas/correos, expone la API JSON `/api/desktop/*` y emite **context packs** de ~2k tokens (~6-10x menos contexto que el JSON crudo).
3. **Rocketbot Studio MCP + Visualizador interactivo (`studio/`)**: servidor MCP completo en Node.js (33 herramientas de agente + 6 herramientas de UI + MCP App `ui://rocketbot/app.html`) con parcheo seguro (`rb_plan_patch` / `rb_apply_patch` con backup automático y `confirm=true`), CRUD de robots/duplicados, diff campo a campo, inspección de módulos, catálogo de comandos, documentación offline y un **visualizador interactivo dual** (funciona como **MCP App** embebida y como **aplicación web local** en el navegador).

## App de escritorio nativa (`desktop/`)

### Descarga directa (Windows — paquete único)

Cada build de `main` publica el artifact `rocket-debugger-desktop-windows` en la pestaña **Actions**, y cada tag `v*` publica en **GitHub Releases** un único paquete todo-en-uno (App Desktop + MCP + CLI):

- **`rocket_debugger_<version>_x64-setup.exe`** — instalador NSIS de 1 clic para Windows x64.
- **`rocket_debugger-portable.exe`** — ejecutable único portable (doble clic para GUI, `mcp` para agentes IA, `pack`/`review`/`list` para CLI).

Ejemplo para conectar el binario único como servidor MCP (`stdio`):

```json
{
  "mcpServers": {
    "rocket-debugger": {
      "command": "C:/ruta/a/rocket_debugger.exe",
      "args": ["mcp"],
      "env": {
        "ROCKETBOT_DB": "C:/ruta/a/tu/robot.db"
      }
    }
  }
}
```

### Desarrollo local (modo navegador + backend Rust o ventana Tauri)

```bash
# Terminal 1: API JSON de depuración sobre Rust
cargo run -p rocketdebug-mcp -- --http 8765

# Terminal 2: frontend React + Vite (http://127.0.0.1:5173)
cd desktop
npm install
npm run dev
```

Para compilar la ventana nativa de escritorio en Windows (requiere toolchain MSVC + WebView2):

```bash
cd desktop
npm ci
npx tauri build
```

## Inicio rápido (Visualizador + MCP Studio)

Requisitos: **Node.js >= 22.5** (incluye `node:sqlite` nativo). No necesitas tener Rocketbot Studio instalado para probar el demo o inspeccionar archivos `.db`.

```bash
cd studio
npm install
npm run demo
npm run web
```

Abre `http://127.0.0.1:8766/` en tu navegador para ver **Rocketbot Studio Inspector**:

- **Flujo**: árbol jerárquico interactivo de comandos con filtro, **subrobots desplegables inline** sin perder el contexto del padre, inspector JSON por nodo y exportación directa de prompt `.md`.
- **Variables**: estado (`usada` / `sin usar`), `data`, `defaultValue` y flags (`CONST`, `DISABLED`).
- **Lint**: puntuación de salud (0-100), **hallazgos agrupados por regla** (filtro por proyecto o robot actual), diagnóstico modular (por qué puede fallar + estructura recomendada), salto directo a cada línea y **prompt editable/descargable en `.md`** listo para delegar a un agente.
- **Módulos y Catálogo**: buscador unificado sobre comandos nativos y módulos externos instalados en Studio.
- **Docs Rocketbot**: búsqueda local sobre `docs.rocketbot.com` (poblar con `npm run docs:crawl`).
- **Logs y Backups**: archivos recientes, líneas de error y backups automáticos de `.db`.

### Conectar el MCP en cualquier cliente (Antigravity, Claude Desktop, Cursor, etc.)

```json
{
  "mcpServers": {
    "rocketbot-studio": {
      "command": "node",
      "args": ["/ruta/a/rocket_debugger/studio/mcp/server.js"],
      "env": {
        "ROCKETBOT_HOME": "/ruta/a/Rocketbot",
        "ROCKETBOT_PROJECTS": "/ruta/a/tus_proyectos"
      }
    }
  }
}
```

- En clientes compatibles con **MCP Apps** (como Antigravity), llama a `rb_open_app` para abrir el visualizador directamente en el panel lateral o vista global (`ui://rocketbot/app.html`).
- Toda operación de escritura (`rb_apply_patch`, `rb_create_robot`, `rb_clone_robot`, `rb_rename_robot`, `rb_delete_robot`, `rb_delete_robot_row`, `rb_dedupe_robots`, `rb_restore_backup`) exige `confirm=true` y genera un backup automático en `studio/backups/`.
- El servidor web (`npm run web`) solo escucha en loopback (`127.0.0.1`) y expone únicamente las 6 herramientas de lectura/previsualización (`rb_app_*`).

### Variables de entorno opcionales (`studio/`)

| Variable | Uso |
|---|---|
| `ROCKETBOT_HOME` | Carpeta de instalación de Rocketbot Studio (habilita catálogo nativo, módulos y logs de Studio). |
| `ROCKETBOT_EXE` | Ruta explícita a `rocketbot.exe` (para `rb_run_robot`). |
| `ROCKETBOT_PROJECTS` | Carpetas raíz separadas por `;` (Windows) o `:` (Unix) donde autodescubrir archivos `.db`. |
| `ROCKETBOT_DEFAULT_PROJECT` | Carpeta o archivo `.db` por defecto. |
| `ROCKETBOT_STUDIO_PORT` | Puerto HTTP de `npm run web` (por defecto `8766`). |
| `ROCKETDEBUG_INBOX_URL` | Enlace opcional de vuelta a la bandeja de entrada de `rocketdebug-mcp`. |

También puedes copiar [`studio/config.example.json`](studio/config.example.json) a `studio/config.json` (gitignored).

## Redirección desde `rocketdebug-mcp` al visualizador Studio

Si ejecutas el motor Rust (`rocketdebug-mcp --http 8765`) junto al visualizador Studio (`npm run web` en `8766`), define `ROCKETDEBUG_STUDIO_URL`:

```powershell
$env:ROCKETDEBUG_STUDIO_URL = "http://127.0.0.1:8766"
cargo run -p rocketdebug-mcp -- --http 8765
```

- `GET /` y `GET /studio` redirigen (`302 Found`) al visualizador **Rocketbot Studio Inspector** conservando los parámetros de consulta (`?robot=...&db=...&line=...&tab=...`), de modo que los enlaces emitidos por `ui_render` abren directamente el robot y línea exactos en el visualizador completo.
- `GET /inbox` conserva siempre la bandeja de entrada clásica del motor Rust.
- Sin `ROCKETDEBUG_STUDIO_URL`, `GET /` sirve directamente la bandeja clásica embebida sin requerir Node.js.

## Uso del motor Rust (`crates/`)

Binarios listos: cada build de `main` deja un artifact `rocketdebug-windows` en la pestaña Actions, y cada tag `v*` publica un Release con `rocketdebug.exe` y `rocketdebug-mcp.exe`.

```bash
cargo run -p rocketdebug-cli -- list
cargo run -p rocketdebug-cli -- pack main --db "studio/demo/robot.db"
cargo run -p rocketdebug-cli -- pack main --db "studio/demo/robot.db" --stats
```

La ejecución desde el motor Rust pasa por `run_robot` (broker con cola FIFO, detección de Studio abierto y verificación de eventos en log; requiere `ROCKETBOT_EXE` y licencia de producción). `rocketdebug pack` además comprueba rutas locales (`RUTA_MIGRADA`) usando `ROCKETDEBUG_LOCAL_ROOTS`.

## Arquitectura

```text
robot.db (N dbs) ──┐
logs/*.log ────────┼──▶ rocketdebug-core (Rust) ──┬──▶ desktop/ (Tauri v2 + React/TS/Tailwind) — app nativa
catalogo / reglas ─┘                              ├──▶ context pack markdown (~2k tokens)
                                                  ├──▶ rocketdebug-mcp (stdio / HTTP + /api/desktop/* + 302)
                                                  └──▶ registro problems.db

robot.db / *.db ───┐
docs.rocketbot.com ┼──▶ studio/ (Node >=22.5) ────┬──▶ MCP server stdio (33 tools + 6 app-only + MCP App)
módulos / catálogo ┘                              ├──▶ servidor web HTTP loopback (127.0.0.1:8766)
                                                  └──▶ visualizador dual (MCP App + Navegador)
```

- Arquitectura detallada: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Sistema de diseño desktop: [`docs/DESIGN.md`](docs/DESIGN.md)
- Esquema del context pack: [`docs/CONTEXT_PACK.md`](docs/CONTEXT_PACK.md)
- Hallazgos fase 0: [`docs/FINDINGS.md`](docs/FINDINGS.md)
- Auditoría: [`docs/AUDIT.md`](docs/AUDIT.md)

## Convenciones y calidad

- Documentación e issues en español. Código e identificadores en inglés.
- Política de cero comentarios en código y configuración: las decisiones viven en `docs/ARCHITECTURE.md`, en los nombres y en los tests.
- Ramas `<tipo>/<slug-en-ingles>`, commits firmados SSH en Conventional Commits y PRs enfocados: ver [`CONTRIBUTING.md`](CONTRIBUTING.md).
- Validación local completa (Rust + `studio/`):

```powershell
pwsh scripts/gate.ps1
```

## Build en Windows sin Visual Studio

```powershell
rustup toolchain install stable-x86_64-pc-windows-gnu
cargo +stable-x86_64-pc-windows-gnu build
```

## Estado medido del motor

Fase 0 validada sobre 28 robots reales en 3 bases: contexto reducido de 102.052 a 16.326 tokens (ratio 6,3x; hasta 10x en robots de 32 nodos), 70 hallazgos accionables y 66 de higiene separados en cubos distintos.
