---
trigger: always_on
---

# Regla para Documentación de Parches y Versionado

Esta regla define el procedimiento obligatorio para versionar cambios, actualizar notas de versión y mantener sincronizados los parámetros de caché en el proyecto.

---

## Esquema de Versionado (SemVer con Pre-releases)

El proyecto utiliza **Semantic Versioning** desacoplado del calendario para que un ciclo de desarrollo pueda durar semanas o meses sin fechas inconsistentes:

- **Formato estable**: `MAJOR.MINOR.PATCH` (ej. `1.0.0`, `1.1.0`, `1.0.1`).
  - **`MAJOR`**: Rework estructural grande o ruptura de compatibilidad (ej. motor 2.5D -> `1.0.0`).
  - **`MINOR`**: Nuevos personajes, escenarios o funcionalidades compatibles.
  - **`PATCH`**: Correcciones de errores o ajustes menores / hotfix.
- **Durante el desarrollo**: `MAJOR.MINOR.PATCH-dev.N` (ej. `1.0.0-dev.6`).
- **Candidata a lanzamiento**: `MAJOR.MINOR.PATCH-rc.N` (ej. `1.0.0-rc.1`).
- **Fecha**: Es un metadato ISO `YYYY-MM-DD` independiente de la versión (`version.json`, notas `.md` y afiche Typst).
- **Historial legado**: Los archivos previos `26.07.02.md`..`26.09.03.md` y sus `.typ` se mantienen archivados sin renombrar en `notas-del-parche/finales/` y `notas-del-parche/promocion/`.

---

## Procedimiento Obligatorio al Modificar Código

Cada vez que se realicen cambios en el código (nuevas características, ajustes de balance o correcciones de errores):

### 1. Fuente única de verdad (`version.json`) y script auxiliar
- Consultar y actualizar [version.json](file:///home/zinko/publico/smashturbanda/version.json) usando [bump-version.mjs](file:///home/zinko/publico/smashturbanda/scripts/bump-version.mjs) (sin ejecutar Git):
  - Incrementar build de desarrollo y sincronizar `index.html` (footer y todos los `?v=...` locales):
    ```bash
    node scripts/bump-version.mjs dev "Resumen breve del cambio"
    ```
  - Cambiar versión objetivo si el alcance crece durante el ciclo:
    ```bash
    node scripts/bump-version.mjs target <X.Y.Z>
    ```
  - Marcar candidata a lanzamiento:
    ```bash
    node scripts/bump-version.mjs rc "Resumen breve"
    ```
  - Cerrar lanzamiento oficial (congela `en-desarrollo.md` en `finales/<X.Y.Z>.md`, sincroniza `index.html` y prepara un `en-desarrollo.md` limpio):
    ```bash
    node scripts/bump-version.mjs release
    ```
  - Al cerrar un lanzamiento oficial, generar también `notas-del-parche/promocion/<X.Y.Z>.typ` (solo secciones 1 y 2) y compilar su PNG pasando siempre `--root .` para evitar conflictos con `TYPST_ROOT`:
    ```bash
    typst compile --root . notas-del-parche/promocion/<X.Y.Z>.typ notas-del-parche/promocion/<X.Y.Z>.png --ppi 150
    ```
    Los `.png`/`.pdf` generados están ignorados en [.gitignore](file:///home/zinko/publico/smashturbanda/.gitignore) y no deben subirse a GitHub.

### 2. Archivo vivo consolidado (`notas-del-parche/en-desarrollo.md`)
- Nunca crear borradores dentro de `notas-del-parche/finales/`. Esa carpeta almacena únicamente versiones publicadas.
- Mantener actualizadas en sitio las 4 secciones de [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md):
  1. `Nuevas características y balance` (público — pasa al afiche Typst).
  2. `Correcciones de bugs antiguos` (público — pasa al afiche Typst).
  3. `Cambios internos y ajustes de desarrollo` (interno — se excluye del afiche Typst).
  4. `Registro de builds` (tabla cronológica compacta: `Build | Fecha | Resumen`).

### 3. Memory Bank
- Actualizar `activeContext.md` y `progress.md` con la versión actual de `version.json` y los cambios relevantes.

---

## Restricciones Obligatorias

1. **Sin comandos de Git**: No ejecutar comandos de `git`. Sugerir al usuario los comandos exactos (p. ej. los que imprime `bump-version.mjs`).
2. **Sin emojis**: Evitar emojis en notas de parche, comentarios de código, scripts y documentos markdown.
3. **Enlaces a Archivos**: Incluir enlaces markdown válidos con el esquema `file://` apuntando a los archivos modificados.
