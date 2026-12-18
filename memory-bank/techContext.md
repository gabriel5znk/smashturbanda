# Technical Context - Smashturbanda

## Technologies & Frameworks
- **Frontend Stack**: Pure HTML5, CSS3, and ES6+ JavaScript.
- **Canvas Rendering**: Dual-layer setup — Three.js (r147 UMD vendored locally at `vendor/three.min.js`) WebGL 2.5D cel-shaded renderer (`renderer25d.js`) behind a transparent 2D Canvas overlay (`#game-canvas`) for projected tags, cooldown micro-bars, damage popups, and automatic 2D Canvas fallback.
- **Networking**: PeerJS (v1.4.7) wrapper for WebRTC (P2P DataChannels).
- **Icons**: Lucide Icons package (dynamic UI symbols).
- **Promotional Materials**: Typst (specifically using `plantilla.typ` in `notas-del-parche/promocion/`).

## Development Setup
- Static file server (e.g. `python3 -m http.server`, Live Server extension, or direct browser loading).
- Run locally by launching `index.html` in a web browser.
- External files read and persisted via native APIs (`localStorage` for configuration storage, `window.crypto` for HMAC-SHA1 signature calculations).

## Versioning & Patch Notes
- **Versioning Standard**: Follows **SemVer** (`MAJOR.MINOR.PATCH`) with `-dev.N` / `-rc.N` pre-releases, decoupled from calendar dates (date stored as ISO metadata). Source of truth: [version.json](file:///home/zinko/publico/smashturbanda/version.json), helper: [bump-version.mjs](file:///home/zinko/publico/smashturbanda/scripts/bump-version.mjs).
  - Living draft during development: [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md). Only published releases live in `notas-del-parche/finales/` (legacy CalVer releases `26.07.02`..`26.09.03` remain archived as-is).
- **Guidelines**: Detailed instructions for versioning, changelogs, promotional posters (Typst), and Git workflows are documented in [guia-notas.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/guia-notas.md).

## Technical Constraints
- No build pipeline (like Webpack or Vite) is active for the production version; it runs directly from vanilla script tags loaded in `index.html`.
- WebRTC requires secure contexts (HTTPS) in modern browsers, particularly for camera, microphone, or secure signaling over public pages.
- **Rendering Performance Budget**: Use `MeshToonMaterial` with a 4-band `DataTexture` ramp (no PBR/post-processing), analytical contact shadows (no shadow map passes), `pixelRatio <= 1.5`, cached `CanvasTexture` surfaces with `THREE.sRGBEncoding`, and fixed-size VFX pools. Always dispose stage/entity objects on match restart.
- **WebRTC Networking**: The game relies on P2P DataChannels via PeerJS. When attaching debug/monitoring listeners to the underlying `RTCPeerConnection`, always use `addEventListener` (not direct `onXXX` property assignment) to avoid breaking PeerJS's internal ICE candidate trickle mechanism. Players on enterprise/public Wi-Fi with AP Isolation or mobile data with aggressive DPI may still require a VPN or standard residential Wi-Fi.
