---
name: versionado-parches
description: >-
  Runbook for Smashturbanda SemVer versioning, consolidated patch notes, cache-bust
  syncing, release freezing, and Typst promotional poster generation. Use when the
  user asks to cut a release, mark a release candidate, change the target SemVer
  version, bump a dev build, or generate a patch poster.
---

# Versionado y Lanzamiento de Parches (Smashturbanda)

Procedimiento paso a paso para operar el sistema SemVer desacoplado del calendario. Referencia completa: [guia-notas.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/guia-notas.md).

## Fuente de verdad y archivos clave

- Estado actual: [version.json](file:///home/zinko/publico/smashturbanda/version.json)
- Borrador vivo consolidado: [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md)
- Releases publicados (no crear borradores aquí): `notas-del-parche/finales/`
- Script sin dependencias (nunca ejecuta Git): [bump-version.mjs](file:///home/zinko/publico/smashturbanda/scripts/bump-version.mjs)
- Plantilla de afiche: [plantilla.typ](file:///home/zinko/publico/smashturbanda/notas-del-parche/promocion/plantilla.typ)

## Flujo según la tarea

### 1. Registrar avance de desarrollo (`-dev.N`)
1. Actualizar en sitio las secciones de [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md):
   - Sección 1 (`Nuevas características y balance`) o 2 (`Correcciones de bugs antiguos`) si afecta al jugador.
   - Sección 3 (`Cambios internos y ajustes de desarrollo`) si es interno o corrige algo introducido en el mismo ciclo.
2. Ejecutar:
   ```bash
   node scripts/bump-version.mjs dev "Resumen breve del cambio"
   ```
   (Usar `--dry-run` primero si se quiere previsualizar.)
3. Verificar que [index.html](file:///home/zinko/publico/smashturbanda/index.html) actualizó el footer y los 8 `?v=...` locales sin tocar CDN ni `vendor/three.min.js?v=0.147.0`.
4. Actualizar `activeContext.md` y `progress.md` en `memory-bank/`.
5. Entregar al usuario el comando `git` sugerido (nunca ejecutar `git`).

### 2. Cambiar la versión objetivo (`target`)
Si el alcance del ciclo crece (ej. de `1.1.0` a `2.0.0`):
```bash
node scripts/bump-version.mjs target <X.Y.Z>
```

### 3. Preparar candidata a lanzamiento (`-rc.N`)
```bash
node scripts/bump-version.mjs rc "Pruebas finales antes de publicar"
```
Validar partidas Local, CPU y Online P2P y consola sin errores antes del cierre.

### 4. Publicar lanzamiento oficial (`release`)
1. Ejecutar:
   ```bash
   node scripts/bump-version.mjs release
   ```
   Esto congela [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md) en `notas-del-parche/finales/<X.Y.Z>.md`, sincroniza [index.html](file:///home/zinko/publico/smashturbanda/index.html) y [version.json](file:///home/zinko/publico/smashturbanda/version.json), y crea un `en-desarrollo.md` limpio para el siguiente ciclo.
2. Generar el afiche `notas-del-parche/promocion/<X.Y.Z>.typ` partiendo de [plantilla.typ](file:///home/zinko/publico/smashturbanda/notas-del-parche/promocion/plantilla.typ):
   - Pasar `parche: "<X.Y.Z>"`, `fecha: "<YYYY-MM-DD>"` y opcionalmente `subtitulo:` / `etiqueta-superior:`.
   - Usar `barra-datos`, `destacado`, `cuadricula-tarjetas`, `tarjeta`, `etiqueta` y `bloque-credito` para dar jerarquía visual limpia.
   - Incluir únicamente las secciones **1** (*Nuevas características y balance*) y **2** (*Correcciones de bugs antiguos*), en lenguaje orientado a jugadores y sin emojis.
   - Excluir explícitamente la sección **3** (*Cambios internos y ajustes de desarrollo*).
3. Compilar el afiche en PNG desde la raíz del repositorio usando siempre `--root .` (evita el error `source file must be contained in project root` cuando `TYPST_ROOT` apunta a otra carpeta en el entorno del usuario):
   ```bash
   typst compile --root . notas-del-parche/promocion/<X.Y.Z>.typ notas-del-parche/promocion/<X.Y.Z>.png --ppi 150
   ```
   Los `.png` y `.pdf` generados en `notas-del-parche/promocion/` quedan ignorados por [.gitignore](file:///home/zinko/publico/smashturbanda/.gitignore) (no se suben a GitHub). Verificar visualmente el PNG generado antes de cerrar.
4. Actualizar `activeContext.md`, `progress.md` y `techContext.md` si cambió alguna decisión.
5. Sugerir al usuario los comandos `git commit`, `git tag -a v<X.Y.Z>` y `git push --tags` que imprime el script (nunca ejecutarlos).

## Validación mínima

- Confirmar JSON válido en [version.json](file:///home/zinko/publico/smashturbanda/version.json) y sintaxis de [bump-version.mjs](file:///home/zinko/publico/smashturbanda/scripts/bump-version.mjs).
- Confirmar que no quedaron borradores en `notas-del-parche/finales/`.
- Confirmar que `index.html` refleja la misma versión que `version.json`.
- En lanzamientos oficiales, confirmar que `notas-del-parche/promocion/<X.Y.Z>.png` se compiló correctamente con `--root .` y que está cubierto por [.gitignore](file:///home/zinko/publico/smashturbanda/.gitignore).
