# Active Context - Smashturbanda

## Current Focus
Lanzamiento oficial de la versión **`1.0.0`** (2026-12-18) con motor gráfico 2.5D limpio y optimizado, nuevo sistema de versionado SemVer y afiche promocional Typst rediseñado. Siguiente ciclo abierto en [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md) (objetivo `1.0.1`).

## Recent Changes (1.0.0 - Lanzamiento Oficial)
1. **Congelamiento de Release `1.0.0`**: Ejecutado `node scripts/bump-version.mjs release`, generando [1.0.0.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/finales/1.0.0.md), sincronizando [version.json](file:///home/zinko/publico/smashturbanda/version.json) y [index.html](file:///home/zinko/publico/smashturbanda/index.html) a `v1.0.0`, y preparando un nuevo [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md) para `1.0.1`.
2. **Afiche Oficial `1.0.0.typ`**: Creado [1.0.0.typ](file:///home/zinko/publico/smashturbanda/notas-del-parche/promocion/1.0.0.typ) con la nueva [plantilla.typ](file:///home/zinko/publico/smashturbanda/notas-del-parche/promocion/plantilla.typ) usando únicamente las secciones públicas 1 y 2.
3. **Automatización y Reglas**: `trigger: always_on` en [patchs.md](file:///home/zinko/publico/smashturbanda/.agents/rules/patchs.md) y runbook bajo demanda en [SKILL.md](file:///home/zinko/publico/smashturbanda/.agents/skills/versionado-parches/SKILL.md).

## Previous Development (1.0.0-dev.6)
1. **Migración a SemVer y Archivo Vivo**: Creados [version.json](file:///home/zinko/publico/smashturbanda/version.json), [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md) y [bump-version.mjs](file:///home/zinko/publico/smashturbanda/scripts/bump-version.mjs); eliminado borrador `finales/26.12.01.md` para que `finales/` contenga solo lanzamientos publicados; actualizados [patchs.md](file:///home/zinko/publico/smashturbanda/.agents/rules/patchs.md), [guia-notas.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/guia-notas.md) y todos los `?v=...` locales + footer en [index.html](file:///home/zinko/publico/smashturbanda/index.html).
2. **Dirección Artística Limpia / Reducción de Brillos**: Reducidos `emissive`, `AdditiveBlending`, `neonLine`, destellos solares, partículas ambientales, `screenFlash`, halos de proyectiles/carga y opacidad de efectos de impacto en los 9 escenarios para lograr un acabado cel-shaded mate más limpio y legible ([renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js), [index.html](file:///home/zinko/publico/smashturbanda/index.html)).

## Previous Development (1.0.0-dev.5 / antes 26.12.01.05)
1. **Optimizaciones de Rendimiento y Memoria**: Cadena del gancho de Blitzcrank convertida a `THREE.InstancedMesh` (20 -> 1 draw call), caché `basicMat` para proyectiles, conjuntos reutilizables y loops sin `.filter()`/`new THREE.Color()` por frame, cursores circulares O(1) en pools de VFX, tope de `180` partículas y `24` popups, `URL.revokeObjectURL` y parada del Worker en `endMatch()`, `getConnectedGamepads()` sin `Array.from()` ([renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js), [game.js](file:///home/zinko/publico/smashturbanda/game.js), [input.js](file:///home/zinko/publico/smashturbanda/input.js), [index.html](file:///home/zinko/publico/smashturbanda/index.html)).
2. **Corrección de Fallos Silenciosos**: `yahuStrikeBomb.damage`, guardia en `setTimeout` de Gordo, partículas `NaN` y división por cero en Guest ([multiplayer.js](file:///home/zinko/publico/smashturbanda/multiplayer.js)) y omisión de partículas por `syncedParticleCount` sustituido por `pt._vfx25d` ([renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js)).

## Previous Development (Parche 26.12.01.04)
1. **Integración Natural de Caras Personalizadas**: Reemplazado el medallón circular por recortes transparentes auto-recortados (`getHeadCutoutTexture()`), contorno fino `#120b18`, anclaje al cuello/collar 3D, ocultamiento de `headBacking`/visor cuando hay foto, orientación horizontal con `facing`, reubicación de la antena de Bomberman sobre el cabello y ajuste del offset de su etiqueta superior ([renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js), [index.html](file:///home/zinko/publico/smashturbanda/index.html)).

## Previous Development (Parche 26.12.01.03)
1. **Rediseño 3D de Proyectiles y Carga de Mago**: Bola de fuego de Mago convertida en cometa multicapa con halo aditivo, corona giratoria, anillo orbital inclinado y estela de brasas/humo; orbe de carga mejorado con anillo giratorio y chispas; flecha de Zoner con aletas y halo cian; bombas con banda, mecha curva, chispa estrellada y anillo de peligro en `bomberman_bomb`; gancho de Blitzcrank de 3 puntas con cadena de 20 eslabones conectados ([renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js), [index.html](file:///home/zinko/publico/smashturbanda/index.html)).

## Previous Development (Parche 26.12.01.02)
1. **Invalidación de Caché y Guardia de Resolución WebGL**: Actualizados los query strings `?v=26.12.01.02` para `renderer25d.js` y `game.js` en [index.html](file:///home/zinko/publico/smashturbanda/index.html) (evita que los navegadores sirvan en caché la versión inicial pixelada `?v=20261218`) y añadida verificación ligera de tamaño de buffer dentro de `render()` en [renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js).

## Previous Development (Parche 26.12.01.01)
1. **Motor Gráfico 2.5D Cel-Shaded con Three.js**: Se agregó [three.min.js](file:///home/zinko/publico/smashturbanda/vendor/three.min.js) (r147 local) y el módulo [renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js) integrado en [game.js](file:///home/zinko/publico/smashturbanda/game.js) e [index.html](file:///home/zinko/publico/smashturbanda/index.html). Mantiene fallback automático al Canvas 2D tradicional si WebGL no está disponible.
2. **9 Escenarios 2.5D y Rigs Articulados**: Entornos cel-shaded con parallax, iluminación diferenciada y props animados para los 9 mapas; rigs jerárquicos con contornos oscuros para los 10 personajes (incluyendo medallones circulares para `img/personas/`), sombras de contacto analíticas, pools fijos de VFX, cámara dinámica estilo Smash, rayos de KO y overlay 2D proyectado.
3. **Verificación y Ajustes en Firefox**: Validado visualmente en `http://127.0.0.1:7887/` sin errores de consola; corregidos `resize()` inicial, limpieza de `entry.root` entre partidas, duplicado de `onMatchStart` en `game.js`, calibración `sRGBEncoding`/luces, textura superior de `islands`, franja curva del dirigible en `zeppelin`, bordes de plataformas y poses de armas/alas.
4. **Notas del Parche**: Registrado originalmente como `26.12.01.md` y migrado posteriormente a [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md) bajo SemVer (`1.0.0-dev.6`).

## Previous Release (Parche 26.09.03 - Lanzamiento Oficial)
1. **Critical WebRTC ICE Handler Fix (26.09.03.02)**: Corrección en `monitorRTCPeerConnection` en [multiplayer.js](file:///home/zinko/publico/smashturbanda/multiplayer.js) reemplazando asignación directa de `pc.onicecandidate` por `addEventListener`, reinicio ICE automático (`restartIce()`) y timeout de 15s.
2. **Random Stage First in Order (26.09.03.01)**: Mapa Aleatorio posicionado primero en [index.html](file:///home/zinko/publico/smashturbanda/index.html) y [multiplayer.js](file:///home/zinko/publico/smashturbanda/multiplayer.js).
3. **Afiche Promocional Typst**: [26.09.03.typ](file:///home/zinko/publico/smashturbanda/notas-del-parche/promocion/26.09.03.typ).

## Next Steps
- Probar partidas reales completas (Local, CPU y Online P2P Host/Guest) con el nuevo renderizador 2.5D y validar rendimiento en hardware de gama baja y dispositivos móviles.
- Ajustar detalles de animación o arte según feedback de jugadores (ej. poses específicas de ataques aéreos o efectos de partículas por personaje).
- Testear la corrección WebRTC de 26.09.03 entre distintas redes.

## Active Decisions
- Conservar arquitectura sin build pipeline: Three.js r147 UMD alojado localmente en `vendor/three.min.js`.
- Mantener renderizado 2.5D puramente reactivo (diff de estado en `renderer25d.js` + hooks locales opcionales) para no alterar `multiplayer.js` ni incrementar tráfico de red.
- Priorizar rendimiento en bajos recursos: toon shading sin PBR ni post-procesado, sombras analíticas sin shadow maps, `pixelRatio <= 1.5`, geometrías/texturas cacheadas y pools fijos de VFX.
- Seguir estrictamente las directrices visuales de [design.md](file:///home/zinko/publico/smashturbanda/design.md).
