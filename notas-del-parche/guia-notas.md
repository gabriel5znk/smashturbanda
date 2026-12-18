# Indicaciones de Versionado, Documentación y Git

## Estructura de Versiones (SemVer)

A partir del cierre de `26.09.03`, el proyecto utiliza **Semantic Versioning** (`MAJOR.MINOR.PATCH`) desacoplado del calendario para soportar ciclos de desarrollo de cualquier duración:

* **`MAJOR`** (`2.0.0`): Rework grande o cambio incompatible (ej. nuevo motor gráfico 2.5D -> `1.0.0`).
* **`MINOR`** (`1.1.0`): Nuevos personajes, escenarios o características compatibles.
* **`PATCH`** (`1.0.1`): Correcciones de errores o hotfixes.
* **Pre-releases**:
  * Desarrollo: `X.Y.Z-dev.N` (ej. `1.0.0-dev.6`).
  * Candidata a lanzamiento: `X.Y.Z-rc.N` (ej. `1.0.0-rc.1`).

La fecha (`YYYY-MM-DD`) se registra como metadato dentro de [version.json](file:///home/zinko/publico/smashturbanda/version.json), las notas `.md` y el afiche Typst (`fecha:`), nunca dentro del número de versión.

Los lanzamientos históricos (`26.07.02`..`26.09.03`) permanecen archivados sin renombrar en `notas-del-parche/finales/` y `notas-del-parche/promocion/`.

---

## Documentación y Directorios

* **`version.json`**: Fuente única de verdad (`version`, `target`, `channel`, `build`, `date`, `lastRelease`).
* **`notas-del-parche/en-desarrollo.md`**: Único archivo vivo durante todo el ciclo. Mantiene las secciones consolidadas en sitio para evitar filtrar decenas de microparches al momento del lanzamiento:
  1. **Nuevas características y balance** (público — va al afiche).
  2. **Correcciones de bugs antiguos** (público — va al afiche).
  3. **Cambios internos y ajustes de desarrollo** (interno — se excluye del afiche).
  4. **Registro de builds** (tabla `Build | Fecha | Resumen`).
* **`notas-del-parche/finales/<X.Y.Z>.md`**: Contiene **únicamente versiones publicadas**. Al cerrar un ciclo se congela `en-desarrollo.md` aquí.

---

## Automatización Ligera (sin build pipeline)

El script [bump-version.mjs](file:///home/zinko/publico/smashturbanda/scripts/bump-version.mjs) actualiza de forma atómica `version.json`, el footer y todos los query strings locales `?v=...` en `index.html`, además de los encabezados de `en-desarrollo.md` (sin ejecutar comandos de Git):

```bash
# Avanzar build de desarrollo y agregar fila al registro
node scripts/bump-version.mjs dev "Resumen breve del cambio"

# Sincronizar index.html y en-desarrollo.md con version.json actual
node scripts/bump-version.mjs sync

# Cambiar la versión objetivo si el alcance del ciclo crece (ej. 1.1.0 -> 2.0.0)
node scripts/bump-version.mjs target 2.0.0

# Pasar a candidata a lanzamiento (rc.1, rc.2, ...)
node scripts/bump-version.mjs rc "Pruebas finales antes de publicar"

# Congelar lanzamiento oficial en finales/<X.Y.Z>.md y preparar siguiente ciclo
node scripts/bump-version.mjs release
```

Se puede agregar `--dry-run` a cualquier comando para previsualizar sin modificar archivos.

---

## Afiches Promocionales

Para cada **lanzamiento oficial** (`X.Y.Z`), se genera un afiche promocional usando Typst:
* **Plantilla base:** [plantilla.typ](file:///home/zinko/publico/smashturbanda/notas-del-parche/promocion/plantilla.typ) (parámetros `parche:`, `fecha:`, `subtitulo:` y `etiqueta-superior:`).
* **Componentes opcionales:** `barra-datos`, `destacado`, `cuadricula-tarjetas`, `tarjeta`, `etiqueta` y `bloque-credito` (mantiene compatibilidad con afiches legados que solo usan `afiche-parche` y `seccion`).
* **Ubicación:** `notas-del-parche/promocion/<X.Y.Z>.typ`.
* **Contenido permitido:** Únicamente las secciones 1 (*Nuevas características y balance*) y 2 (*Correcciones de bugs antiguos*) de `finales/<X.Y.Z>.md`, excluyendo la sección 3 (cambios internos y fixes de desarrollo).
* **Tono:** Enfocado en jugadores y experiencia de juego, sin detalles técnicos innecesarios.
* **Compilación automática a PNG:** Al cerrar una versión oficial, el agente debe compilar el afiche pasando siempre `--root .` (evita el error `source file must be contained in project root` si el entorno define `TYPST_ROOT` apuntando a otro directorio):
  ```bash
  typst compile --root . notas-del-parche/promocion/<X.Y.Z>.typ notas-del-parche/promocion/<X.Y.Z>.png --ppi 150
  ```
  (Opcionalmente, el mismo comando cambiando `.png` por `.pdf` y omitiendo `--ppi 150` si se requiere PDF.) Los archivos exportados (`.png`, `.pdf` y demás imágenes dentro de `notas-del-parche/promocion/` o con prefijo `poster-`) están excluidos en [.gitignore](file:///home/zinko/publico/smashturbanda/.gitignore) para que no se suban a GitHub.

---

## Flujo de Trabajo en Git

_Nota Importante: Si eres una IA, no ejecutes ningún comando de git; solo sugiere los comandos al usuario._

### 1. Desarrollo (`-dev.N` / `-rc.N`)
```bash
git add .
git commit -m "build(X.Y.Z-dev.N)"
```

### 2. Publicación oficial (`X.Y.Z`)
```bash
git add .
git commit -m "release: version X.Y.Z"
git tag -a vX.Y.Z -m "Parche publico X.Y.Z"
git push origin <rama-actual> && git push origin --tags
```
