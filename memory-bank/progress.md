# Project Progress - Smashturbanda

## Current Version
- **Last Published Release**: `1.0.1` (2026-12-18, SemVer; fixes lobby/proyectiles online, perfil `2.5D Ligero` + selector gráfico, Wake Lock/fullscreen estable y controles táctiles rediseñados)
- **Next Target**: `1.0.2` (ciclo limpio en [en-desarrollo.md](file:///home/zinko/publico/smashturbanda/notas-del-parche/en-desarrollo.md))

## What Works
- **2.5D Rendering Engine**: Stylized cel-shaded Three.js WebGL renderer ([renderer25d.js](file:///home/zinko/publico/smashturbanda/renderer25d.js)) with local `vendor/three.min.js`, 9 themed 2.5D stages, 10 articulated fighter rigs, dynamic Smash-style camera, pooled 3D VFX (slashes, shockwaves, hit stars, afterimages, KO blast beams), analytical contact shadows, projected 2D overlay tags/cooldowns/offscreen bubbles, `prefers-reduced-motion` support, and automatic Canvas 2D fallback.
- **Gameplay System**: Real-time platform physics, platform drop, gravity, collision detection, damage multiplier percentage, and blast zones.
- **Game Modes**: Versus Local, Versus CPU, Online (P2P), and Training Mode.
- **Roster & Archetypes**: Multiple selectable characters including: Mago (balanced), Sonic (fast), Gordo (heavy), Zoner (ranged), Palomo (flyer), Blitzcrank (hook/pull), Yone, Bomberman (bombs), and Terranova (earth walls).
- **Controls & Input**: Full keyboard support + Gamepad API support (up to 4 controllers auto-mapped and rebindable). Logic OR for mixed control schemes.
- **Settings**: Audio control, remappable key bindings, custom TURN server configuration.
- **Network Sync**: Compressed tuple-based state transfer, delta-input streaming, fallback to Google STUN servers.

## What's Left to Build
- Any game balance adjustments requested by users.
- Additional characters or stages.
- UI enhancements to further polished states.

## Known Issues / Roadblocks
- **WebRTC ICE Handler Bug (FIXED in 26.09.03.02)**: The `monitorRTCPeerConnection` debug function was overwriting PeerJS's internal `onicecandidate` handler via direct property assignment, preventing ICE candidate trickle. This caused most cross-network connections to fail randomly. Fixed by switching to `addEventListener`. Added ICE restart fallback and 15s connection timeout.
- **WebRTC P2P Over Mobile Data (Symmetric NAT / DPI)**: Some mobile networks with aggressive DPI or enterprise Wi-Fis with AP Isolation may still block WebRTC. Players must use standard residential Wi-Fi or a VPN.
- **Online Lobby Character Selection Bug (FIXED in 1.0.1)**: Clicking character cards in `vs_online` omitted assigning `selectedCharLocal`, keeping Mago locked.
- **Online Missing Projectiles Bug (FIXED in 1.0.1)**: `DYNAMIC_ENTITIES_SCHEMA.projectiles` omitted `vx`, `vy`, `attackerId`, `life`, and `explosionRadius`, causing `NaN` rotation matrices in WebGL on Guest clients, missing Blitzcrank hook chains, and stale meshes on slot reuse.
- **Mobile FPS / Fullscreen Churn (FIXED in 1.0.1)**: Confirmed working on real mobile device after removing dynamic backbuffer resizing, caching projectile geometries/materials, adding `25d_lite` + `2d` graphics selector, removing per-packet P2P logging, switching root layout off `100dvh`, adding Wake Lock, and preventing `#mobile-rotation-prompt` from re-appearing during matches or after landscape/dismiss.
- No other active bugs reported for the current release.
