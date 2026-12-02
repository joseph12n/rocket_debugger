# Sistema de Diseño — rocket_debugger Desktop

## Modo y dirección visual

- **Modo:** `Operate` (herramienta técnica de depuración de uso diario). La interfaz debe desaparecer detrás del flujo, los errores y el diagnóstico.
- **Carácter:** instrumento de ingeniería sobrio de alta densidad (inspirado en editores y depuradores nativos de escritorio), con bordes hairline de `1px`, geometría precisa (`sharp`, radios de `4px` y `6px`) y sin tarjetas anidadas decorativas.

## Tipografía (auto-hospedada offline)

- **Interfaz:** `IBM Plex Sans` (`400`, `500`, `600`) empaquetada en el bundle mediante `@fontsource/ibm-plex-sans`.
- **Código, líneas, IDs, JSON y métricas:** `IBM Plex Mono` (`400`, `500`, `600`) mediante `@fontsource/ibm-plex-mono` con `font-variant-numeric: tabular-nums`.
- **Escala fija:** `11px` (metadatos/atajos), `12px` (filas, tablas, controles), `13px` (cuerpo e inspector), `14px` (encabezados de panel), `20px` (título principal de bienvenida).

## Color

Neutros carbón sin tinte azulado en oscuro y papel técnico cálido en claro. El color se reserva para acciones primarias y señal diagnóstica:

| Token | Oscuro | Claro | Uso |
|---|---|---|---|
| `--bg-app` | `#0d0e10` | `#fafaf8` | Lienzo principal (árbol de flujo, tablas, diffs) |
| `--bg-panel` | `#131517` | `#f3f2ee` | Barra superior, sidebar e inspector |
| `--bg-elevated` | `#1a1d21` | `#ffffff` | Inputs, bloques JSON, controles secundarios |
| `--border-subtle` | `#24272c` | `#e2e0d8` | Divisores hairline `1px` |
| `--border-strong` | `#343942` | `#cbc8be` | Controles interactivos y contenedores de subrobot |
| `--text-primary` | `#f0f2f4` | `#16171a` | Texto principal y valores activos |
| `--text-secondary` | `#a1a8b0` | `#4c5057` | Etiquetas y descripciones |
| `--text-muted` | `#747c86` | `#636871` | Números de línea y metadatos secundarios (contraste >= 4.5:1) |
| `--accent` | `#14b8a6` | `#0d7c7b` | Acción primaria, foco y selección |
| `--accent-solid` | `#0d7c7b` | `#0d7c7b` | Botón primario con texto `#ffffff` (contraste >= 4.9:1) |
| `--danger` | `#f05252` | `#c81e1e` | Errores vivos en logs y hallazgos bloqueantes |
| `--warn` | `#e3a008` | `#a16207` | Alertas accionables y advertencias |
| `--ok` | `#2ea043` | `#15803d` | Estado sano y adiciones en diff |

## Reglas de composición y superficie

- Sin tarjetas anidadas ni grillas de KPIs en cajas; métricas resumidas en una sola línea tabular separada por hairline.
- Sin etiquetas *eyebrow* / *kicker* encima de títulos.
- Sin barras laterales de color (`border-l-2`) sobre contenedores redondeados; los subrobots desplegados inline usan borde completo `1px` con cabecera técnica.
- Superficies nativas del navegador tematizadas (`::selection`, `caret-color`, `:focus-visible`, scrollbars y `tabular-nums`).

## Movimiento

- **Atajos frecuentes (`Ctrl+K`):** `0ms`, apertura instantánea sin transición.
- **Botones:** `transition: transform 140ms var(--ease-out), background-color 140ms ease, border-color 140ms ease` con `:active { transform: scale(0.97) }`.
- **Modales y toasts:** entrada sutil desde `scale(0.97)` + `opacity: 0` en `180ms cubic-bezier(0.23, 1, 0.32, 1)`.
- Respeta `prefers-reduced-motion: reduce`.
