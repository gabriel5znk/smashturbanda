// Smashturbanda 2.5D Stylized WebGL Renderer (Three.js + lightweight 2D projected overlay)
// Designed for low-resource performance: toon shading (no heavy PBR/post-processing),
// analytical contact shadows (zero shadow-map pass overhead), cached procedural textures,
// shared geometries, and fixed-size VFX pools.

(function () {
    'use strict';

    const S = 0.02; // 1 world unit = 50 physics px (1200x800 -> 24x16 world units)
    const PLAYER_COLORS = ['#00ccff', '#ff0055', '#ffcc00', '#00ff00'];
    const INK_COLOR = 0x120b18; // Off-black per design.md
    const MAX_PARTICLES = 150;
    const MAX_PARTICLES_MOBILE = 24;
    const MAX_SHOCKWAVES = 20;
    const MAX_SLASHES = 16;
    const MAX_GHOSTS = 18;
    const MAX_KO_BEAMS = 6;
    const MAX_HIT_STARS = 12;

    function toWX(px) { return (px - V_WIDTH * 0.5) * S; }
    function toWY(py) { return (V_HEIGHT * 0.5 - py) * S; }

    function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function damp(a, b, lambda, dt) { return lerp(a, b, 1 - Math.exp(-lambda * dt)); }

    function safeDisposeObject(obj) {
        if (!obj) return;
        obj.traverse(child => {
            if (child.geometry && !child.userData.sharedGeo) {
                child.geometry.dispose();
            }
            if (child.material) {
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                mats.forEach(m => {
                    if (m && !m.userData.sharedMat) {
                        if (m.map && !m.map.userData.sharedTex) m.map.dispose();
                        m.dispose();
                    }
                });
            }
        });
    }

    // -------------------------------------------------------------------------
    // Procedural Texture & Shared Material Cache
    // -------------------------------------------------------------------------
    class AssetBank {
        constructor() {
            this.textures = new Map();
            this.materials = new Map();
            this.geos = new Map();
            this.toonGradient = this.createToonGradient();
            this.softCircle = this.createSoftCircleTexture();
            this.shadowTex = this.createShadowTexture();
            this.hitStarTex = this.createHitStarTexture();
            this.outlineMat = new THREE.MeshBasicMaterial({
                color: INK_COLOR,
                side: THREE.BackSide
            });
            this.outlineMat.userData.sharedMat = true;
            this.headTextures = new Map();
            this.itemTextures = new Map();
        }

        createToonGradient() {
            // 4-band anime cel shading ramp (crisp shadows, rich midtones, bright rim)
            const data = new Uint8Array([
                108, 108, 128, 255,
                168, 168, 182, 255,
                225, 225, 232, 255,
                255, 255, 255, 255
            ]);
            const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
            tex.minFilter = THREE.NearestFilter;
            tex.magFilter = THREE.NearestFilter;
            tex.generateMipmaps = false;
            tex.needsUpdate = true;
            tex.userData.sharedTex = true;
            return tex;
        }

        createSoftCircleTexture() {
            const c = document.createElement('canvas');
            c.width = 64; c.height = 64;
            const g = c.getContext('2d');
            const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
            grad.addColorStop(0, 'rgba(255,255,255,1)');
            grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
            grad.addColorStop(0.7, 'rgba(255,255,255,0.2)');
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = grad;
            g.fillRect(0, 0, 64, 64);
            const tex = new THREE.CanvasTexture(c);
            tex.userData.sharedTex = true;
            return tex;
        }

        createShadowTexture() {
            const c = document.createElement('canvas');
            c.width = 64; c.height = 64;
            const g = c.getContext('2d');
            const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
            grad.addColorStop(0, 'rgba(18,11,24,0.68)');
            grad.addColorStop(0.55, 'rgba(18,11,24,0.34)');
            grad.addColorStop(1, 'rgba(18,11,24,0)');
            g.fillStyle = grad;
            g.fillRect(0, 0, 64, 64);
            const tex = new THREE.CanvasTexture(c);
            tex.userData.sharedTex = true;
            return tex;
        }

        createHitStarTexture() {
            const c = document.createElement('canvas');
            c.width = 128; c.height = 128;
            const g = c.getContext('2d');
            g.translate(64, 64);
            // Outer comic star
            g.fillStyle = '#ffcc00';
            g.beginPath();
            const spikes = 10;
            for (let i = 0; i < spikes * 2; i++) {
                const r = i % 2 === 0 ? 60 : 20;
                const a = (i / (spikes * 2)) * Math.PI * 2;
                const x = Math.cos(a) * r;
                const y = Math.sin(a) * r;
                if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
            }
            g.closePath();
            g.fill();
            // Inner hot white core
            g.fillStyle = '#ffffff';
            g.beginPath();
            for (let i = 0; i < spikes * 2; i++) {
                const r = i % 2 === 0 ? 36 : 12;
                const a = (i / (spikes * 2)) * Math.PI * 2;
                const x = Math.cos(a) * r;
                const y = Math.sin(a) * r;
                if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
            }
            g.closePath();
            g.fill();
            const tex = new THREE.CanvasTexture(c);
            tex.userData.sharedTex = true;
            return tex;
        }

        spriteMat(key, tex, colorHex, opacity = 1) {
            const mKey = `spr_${key}_${colorHex}_${opacity}`;
            if (this.materials.has(mKey)) return this.materials.get(mKey);
            const mat = new THREE.SpriteMaterial({
                map: tex,
                color: colorHex,
                transparent: true,
                opacity,
                depthWrite: false
            });
            mat.userData.sharedMat = true;
            this.materials.set(mKey, mat);
            return mat;
        }

        toonMat(hex, opts = {}) {
            const key = `toon_${hex}_${opts.emissive || 0}_${opts.emissiveIntensity || 0}_${opts.opacity || 1}_${opts.side || 0}`;
            if (!opts.unique && this.materials.has(key)) return this.materials.get(key);
            const mat = new THREE.MeshToonMaterial({
                color: hex,
                gradientMap: this.toonGradient,
                emissive: opts.emissive || 0x000000,
                emissiveIntensity: opts.emissiveIntensity || 0,
                transparent: opts.opacity !== undefined && opts.opacity < 1,
                opacity: opts.opacity !== undefined ? opts.opacity : 1,
                side: opts.side !== undefined ? opts.side : THREE.FrontSide
            });
            if (!opts.unique) {
                mat.userData.sharedMat = true;
                this.materials.set(key, mat);
            }
            return mat;
        }

        basicMat(hex, opts = {}) {
            const op = opts.opacity !== undefined ? opts.opacity : 1;
            const side = opts.side !== undefined ? opts.side : THREE.FrontSide;
            const dw = opts.depthWrite !== undefined ? opts.depthWrite : true;
            const key = `basic_${hex}_${op}_${side}_${dw ? 1 : 0}`;
            if (!opts.unique && this.materials.has(key)) return this.materials.get(key);
            const mat = new THREE.MeshBasicMaterial({
                color: hex,
                transparent: op < 1,
                opacity: op,
                side,
                depthWrite: dw
            });
            if (!opts.unique) {
                mat.userData.sharedMat = true;
                this.materials.set(key, mat);
            }
            return mat;
        }

        geo(key, builder) {
            if (!this.geos.has(key)) {
                const g = builder();
                g.userData.sharedGeo = true;
                this.geos.set(key, g);
            }
            return this.geos.get(key);
        }

        getSurfaceTexture(kind) {
            if (this.textures.has(kind)) return this.textures.get(kind);
            const c = document.createElement('canvas');
            c.width = 256; c.height = 128;
            const g = c.getContext('2d');

            if (kind === 'marble') {
                g.fillStyle = '#2d3556';
                g.fillRect(0, 0, 256, 128);
                g.strokeStyle = 'rgba(148, 163, 224, 0.25)';
                g.lineWidth = 3;
                for (let x = 0; x <= 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
                g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64); g.stroke();
                g.fillStyle = 'rgba(255, 204, 0, 0.22)';
                g.fillRect(0, 0, 256, 12);
                g.fillStyle = 'rgba(99, 102, 241, 0.25)';
                for (let x = 16; x < 256; x += 64) g.fillRect(x, 30, 32, 8);
            } else if (kind === 'obsidian') {
                g.fillStyle = '#18142b';
                g.fillRect(0, 0, 256, 128);
                g.strokeStyle = 'rgba(0, 204, 255, 0.45)';
                g.lineWidth = 3;
                g.beginPath();
                g.moveTo(0, 28); g.lineTo(72, 28); g.lineTo(96, 52); g.lineTo(256, 52);
                g.stroke();
                g.strokeStyle = 'rgba(255, 0, 85, 0.35)';
                g.beginPath();
                g.moveTo(0, 96); g.lineTo(140, 96); g.lineTo(164, 72); g.lineTo(256, 72);
                g.stroke();
                g.fillStyle = 'rgba(255, 204, 0, 0.16)';
                g.fillRect(0, 0, 256, 6);
            } else if (kind === 'steel') {
                g.fillStyle = '#334155';
                g.fillRect(0, 0, 256, 128);
                g.fillStyle = '#475569';
                g.fillRect(0, 0, 256, 20);
                // Hazard diagonal stripes at bottom
                g.save();
                g.beginPath(); g.rect(0, 96, 256, 32); g.clip();
                g.fillStyle = '#1e293b'; g.fillRect(0, 96, 256, 32);
                g.fillStyle = '#d99e0b';
                for (let x = -40; x < 300; x += 32) {
                    g.beginPath();
                    g.moveTo(x, 128); g.lineTo(x + 16, 96); g.lineTo(x + 30, 96); g.lineTo(x + 14, 128);
                    g.fill();
                }
                g.restore();
                // Rivets
                g.fillStyle = '#94a3b8';
                for (let x = 16; x < 256; x += 32) {
                    g.beginPath(); g.arc(x, 10, 3, 0, Math.PI * 2); g.fill();
                    g.beginPath(); g.arc(x, 82, 3, 0, Math.PI * 2); g.fill();
                }
            } else if (kind === 'brick' || kind === 'brickCracked') {
                g.fillStyle = kind === 'brickCracked' ? '#4a2511' : '#6f4222';
                g.fillRect(0, 0, 256, 128);
                g.strokeStyle = '#29150b';
                g.lineWidth = 4;
                for (let row = 0; row < 4; row++) {
                    const y = row * 32;
                    g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
                    const off = (row % 2) * 32;
                    for (let x = off; x < 256; x += 64) {
                        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke();
                    }
                    g.fillStyle = row % 2 === 0 ? 'rgba(255,220,170,0.08)' : 'rgba(0,0,0,0.08)';
                    g.fillRect(0, y + 2, 256, 12);
                }
                if (kind === 'brickCracked') {
                    g.strokeStyle = '#ff6b00';
                    g.lineWidth = 4;
                    g.beginPath();
                    g.moveTo(40, 0); g.lineTo(66, 48); g.lineTo(54, 78); g.lineTo(92, 128);
                    g.moveTo(168, 0); g.lineTo(148, 52); g.lineTo(182, 92); g.lineTo(170, 128);
                    g.moveTo(66, 48); g.lineTo(118, 60);
                    g.stroke();
                }
            } else if (kind === 'grassTop') {
                g.fillStyle = '#16a34a';
                g.fillRect(0, 0, 256, 128);
                g.fillStyle = '#22c55e';
                for (let x = 0; x < 256; x += 32) {
                    g.fillRect(x + 4, 8, 24, 52);
                    g.fillRect(x + 12, 70, 20, 48);
                }
                g.fillStyle = '#4ade80';
                for (let x = 8; x < 256; x += 48) {
                    g.fillRect(x, 22, 10, 10);
                    g.fillRect(x + 22, 84, 12, 8);
                }
                g.fillStyle = 'rgba(255, 255, 200, 0.35)';
                for (let x = 20; x < 256; x += 64) {
                    g.beginPath(); g.arc(x, 42, 4, 0, Math.PI * 2); g.fill();
                    g.beginPath(); g.arc(x + 30, 96, 3, 0, Math.PI * 2); g.fill();
                }
            } else if (kind === 'grass') {
                g.fillStyle = '#5c4028';
                g.fillRect(0, 0, 256, 128);
                g.fillStyle = '#472f1d';
                for (let x = 0; x < 256; x += 48) {
                    g.fillRect(x, 42, 28, 30);
                    g.fillRect(x + 18, 78, 30, 32);
                }
                // Lush grass lip across top
                g.fillStyle = '#22c55e';
                g.fillRect(0, 0, 256, 28);
                g.fillStyle = '#4ade80';
                g.fillRect(0, 0, 256, 10);
                g.fillStyle = '#16a34a';
                for (let x = 0; x < 256; x += 24) {
                    g.beginPath();
                    g.moveTo(x, 26); g.lineTo(x + 12, 46); g.lineTo(x + 24, 26);
                    g.fill();
                }
            } else if (kind === 'sandstone') {
                g.fillStyle = '#b48243';
                g.fillRect(0, 0, 256, 128);
                g.fillStyle = '#d4a359';
                g.fillRect(0, 0, 256, 24);
                g.fillStyle = '#78501f';
                g.fillRect(0, 48, 256, 14);
                // Stepped motif
                g.fillStyle = '#ffcc00';
                for (let x = 8; x < 256; x += 32) {
                    g.fillRect(x, 51, 16, 8);
                    g.fillRect(x + 4, 26, 8, 10);
                }
                g.strokeStyle = 'rgba(70,40,12,0.35)';
                g.lineWidth = 3;
                for (let x = 0; x < 256; x += 64) { g.beginPath(); g.moveTo(x, 24); g.lineTo(x, 128); g.stroke(); }
            } else if (kind === 'basaltLava') {
                g.fillStyle = '#261a24';
                g.fillRect(0, 0, 256, 128);
                g.fillStyle = '#3b2632';
                g.fillRect(10, 12, 70, 42);
                g.fillRect(110, 24, 90, 50);
                g.fillRect(40, 74, 100, 42);
                // Glowing magma cracks
                g.strokeStyle = '#ff4d00';
                g.lineWidth = 5;
                g.beginPath();
                g.moveTo(0, 62); g.lineTo(80, 54); g.lineTo(118, 96); g.lineTo(190, 74); g.lineTo(256, 92);
                g.moveTo(92, 0); g.lineTo(80, 54);
                g.moveTo(196, 0); g.lineTo(212, 42); g.lineTo(190, 74);
                g.stroke();
                g.strokeStyle = '#ffcc00';
                g.lineWidth = 2;
                g.stroke();
            } else if (kind === 'woodDeck') {
                g.fillStyle = '#7c4a26';
                g.fillRect(0, 0, 256, 128);
                g.strokeStyle = '#4a2810';
                g.lineWidth = 3;
                for (let y = 0; y < 128; y += 26) {
                    g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
                    const off = ((y / 26) % 2) * 44;
                    for (let x = off; x < 256; x += 88) {
                        g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 26); g.stroke();
                    }
                }
                g.fillStyle = '#d4a020';
                g.fillRect(0, 0, 256, 10);
                g.fillRect(0, 118, 256, 10);
            } else if (kind === 'templeMarble') {
                g.fillStyle = '#d6d3cb';
                g.fillRect(0, 0, 256, 128);
                g.fillStyle = '#ede9df';
                g.fillRect(0, 0, 256, 20);
                g.fillStyle = '#14b8a6';
                g.fillRect(0, 24, 256, 12);
                g.fillStyle = '#d9a429';
                for (let x = 0; x < 256; x += 32) {
                    g.fillRect(x + 6, 48, 20, 20);
                }
                g.strokeStyle = 'rgba(100,90,75,0.28)';
                g.lineWidth = 3;
                for (let x = 0; x < 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
            }

            const tex = new THREE.CanvasTexture(c);
            tex.encoding = THREE.sRGBEncoding;
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.userData.sharedTex = true;
            this.textures.set(kind, tex);
            return tex;
        }

        getSkyTexture(stageKey, isLite = false) {
            const key = `sky_${stageKey}_${isLite ? 'l' : 'h'}`;
            if (this.textures.has(key)) return this.textures.get(key);
            const cw = isLite ? 512 : 1024;
            const ch = isLite ? 256 : 512;
            const c = document.createElement('canvas');
            c.width = cw; c.height = ch;
            const g = c.getContext('2d');
            const grad = g.createLinearGradient(0, 0, 0, ch);

            const palettes = {
                battlefield: ['#100a24', '#26184c', '#5b2a6e', '#d97757', '#26163a'],
                destination: ['#080614', '#130b2e', '#261248', '#0e2948', '#07040f'],
                moving:      ['#1b2538', '#334155', '#7c5347', '#d98a4e', '#1e1b24'],
                islands:     ['#0369a1', '#0ea5e9', '#7dd3fc', '#fed7aa', '#0284c7'],
                castle:      ['#0f1224', '#1e1f3b', '#3b2447', '#7c3238', '#150e1c'],
                pyramid:     ['#1e1b4b', '#581c87', '#c2410c', '#fbbf24', '#78350f'],
                volcano:     ['#180a10', '#3a0e16', '#7f1d1d', '#ea580c', '#450a0a'],
                zeppelin:    ['#0c4a6e', '#0284c7', '#38bdf8', '#fde68a', '#bae6fd'],
                temple:      ['#134e4a', '#0f766e', '#f59e0b', '#fef3c7', '#e0f2fe']
            };
            const pal = palettes[stageKey] || palettes.battlefield;
            grad.addColorStop(0, pal[0]);
            grad.addColorStop(0.32, pal[1]);
            grad.addColorStop(0.62, pal[2]);
            grad.addColorStop(0.82, pal[3]);
            grad.addColorStop(1, pal[4]);
            g.fillStyle = grad;
            g.fillRect(0, 0, cw, ch);

            // Soft subtle horizon warmth (avoid harsh glaring spotlight behind fighters)
            if (stageKey === 'battlefield' || stageKey === 'temple' || stageKey === 'pyramid' || stageKey === 'islands' || stageKey === 'zeppelin') {
                const sunY = (stageKey === 'islands' || stageKey === 'zeppelin' ? 245 : 325) * (ch / 512);
                const sunR = (stageKey === 'pyramid' ? 110 : 85) * (cw / 1024);
                const sg = g.createRadialGradient(cw * 0.5, sunY, 16 * (cw / 1024), cw * 0.5, sunY, sunR * 2.2);
                sg.addColorStop(0, 'rgba(255, 240, 210, 0.34)');
                sg.addColorStop(0.38, 'rgba(255, 198, 120, 0.16)');
                sg.addColorStop(1, 'rgba(255, 160, 80, 0)');
                g.fillStyle = sg;
                g.fillRect(0, 0, cw, ch);
            }

            // Crisp stars for dark / cosmic skies
            if (stageKey === 'battlefield' || stageKey === 'destination' || stageKey === 'castle' || stageKey === 'volcano') {
                const count = Math.round((stageKey === 'destination' ? 240 : 110) * (isLite ? 0.5 : 1));
                let seed = stageKey.length * 1337;
                const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
                for (let i = 0; i < count; i++) {
                    const x = rand() * cw;
                    const y = rand() * (340 * (ch / 512));
                    const r = (rand() * 1.9 + 0.6) * (cw / 1024);
                    g.fillStyle = rand() > 0.8 ? 'rgba(0,204,255,0.85)' : `rgba(255,255,255,${0.4 + rand() * 0.58})`;
                    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
                }
            }

            const tex = new THREE.CanvasTexture(c);
            tex.encoding = THREE.sRGBEncoding;
            tex.userData.sharedTex = true;
            this.textures.set(key, tex);
            return tex;
        }

        getHeadCutoutTexture(name) {
            if (this.headTextures.has(name)) return this.headTextures.get(name);
            const img = (typeof headImages !== 'undefined') ? headImages[name] : null;
            if (!img || !img.complete || img.naturalWidth === 0) return null;

            const iw = img.naturalWidth, ih = img.naturalHeight;
            // Downsample to max 256px to scan alpha bounds quickly and keep GPU memory minimal
            const tmpScale = Math.min(1, 256 / Math.max(iw, ih));
            const tw = Math.max(1, Math.round(iw * tmpScale));
            const th = Math.max(1, Math.round(ih * tmpScale));
            const tmp = document.createElement('canvas');
            tmp.width = tw; tmp.height = th;
            const tg = tmp.getContext('2d', { willReadFrequently: true });
            tg.drawImage(img, 0, 0, tw, th);

            let minX = tw, minY = th, maxX = 0, maxY = 0;
            try {
                const pixels = tg.getImageData(0, 0, tw, th).data;
                for (let y = 0; y < th; y++) {
                    for (let x = 0; x < tw; x++) {
                        if (pixels[(y * tw + x) * 4 + 3] > 28) {
                            if (x < minX) minX = x;
                            if (x > maxX) maxX = x;
                            if (y < minY) minY = y;
                            if (y > maxY) maxY = y;
                        }
                    }
                }
            } catch (_) {
                minX = 0; minY = 0; maxX = tw - 1; maxY = th - 1;
            }
            if (maxX <= minX || maxY <= minY) {
                minX = 0; minY = 0; maxX = tw - 1; maxY = th - 1;
            }

            const cropW = maxX - minX + 1;
            const cropH = maxY - minY + 1;
            const pad = 6; // Room for subtle dark ink silhouette contour
            const outSize = 256;
            const innerMax = outSize - pad * 2;
            const fit = Math.min(innerMax / cropW, innerMax / cropH);
            const dw = Math.round(cropW * fit);
            const dh = Math.round(cropH * fit);
            const dx = Math.round((outSize - dw) * 0.5);
            const dy = outSize - pad - dh; // Anchor chin/bottom cleanly at base!

            // Build solid #120b18 silhouette mask matching the 3D bodies' cel-shaded ink contour
            const sil = document.createElement('canvas');
            sil.width = outSize; sil.height = outSize;
            const sg = sil.getContext('2d');
            sg.drawImage(tmp, minX, minY, cropW, cropH, dx, dy, dw, dh);
            sg.globalCompositeOperation = 'source-in';
            sg.fillStyle = '#120b18';
            sg.fillRect(0, 0, outSize, outSize);

            const out = document.createElement('canvas');
            out.width = outSize; out.height = outSize;
            const g = out.getContext('2d');
            const outlineR = 3.2;
            for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2;
                g.drawImage(sil, Math.cos(a) * outlineR, Math.sin(a) * outlineR);
            }
            g.drawImage(tmp, minX, minY, cropW, cropH, dx, dy, dw, dh);

            const tex = new THREE.CanvasTexture(out);
            tex.encoding = THREE.sRGBEncoding;
            tex.userData.sharedTex = true;
            const info = { tex, aspect: cropW / cropH, widthRatio: dw / outSize, heightRatio: dh / outSize };
            this.headTextures.set(name, info);
            return info;
        }

        getItemTexture(type) {
            if (this.itemTextures.has(type)) return this.itemTextures.get(type);
            const img = (typeof itemImages !== 'undefined') ? itemImages[type] : null;
            if (!img || !img.complete || img.naturalWidth === 0) return null;
            const tex = new THREE.CanvasTexture(img);
            tex.encoding = THREE.sRGBEncoding;
            tex.userData.sharedTex = true;
            this.itemTextures.set(type, tex);
            return tex;
        }
    }

    // Helper: create a cel-shaded mesh with optional crisp dark anime ink hull
    function makeToonMesh(geo, mat, bank, outlineThickness = 0) {
        const mesh = new THREE.Mesh(geo, mat);
        if (outlineThickness > 0 && bank) {
            const hull = new THREE.Mesh(geo, bank.outlineMat);
            hull.userData.sharedGeo = true;
            hull.scale.setScalar(1 + outlineThickness);
            mesh.add(hull);
        }
        return mesh;
    }

    // -------------------------------------------------------------------------
    // Main 2.5D Renderer
    // -------------------------------------------------------------------------
    class SmashRenderer25D {
        constructor(overlayCanvas) {
            this.enabled = false;
            this.overlayCanvas = overlayCanvas;
            this.overlayCtx = overlayCanvas.getContext('2d');
            this.reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            this.isMobile = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
                ((navigator.maxTouchPoints > 0) && Math.min(window.screen.width || 9999, window.screen.height || 9999) <= 900);
            this.graphicsMode = this.readSavedGraphicsMode();
            this.resolvedMode = this.resolveGraphicsMode(this.graphicsMode);
            this.isLite = (this.resolvedMode === '25d_lite');
            this._lastW = 0;
            this._lastH = 0;
            this._lastEffectivePR = 0;
            this.canvas3d = null;
            this.renderer = null;

            if (this.resolvedMode === '2d') {
                this.enabled = false;
                return;
            }

            if (typeof THREE === 'undefined') {
                console.warn('SmashRenderer25D: THREE not loaded, falling back to 2D canvas.');
                return;
            }

            try {
                this.canvas3d = document.createElement('canvas');
                this.canvas3d.id = 'game-canvas-3d';
                this.canvas3d.setAttribute('aria-hidden', 'true');
                this.canvas3d.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;z-index:0;pointer-events:none;display:block;touch-action:none;';
                overlayCanvas.parentNode.insertBefore(this.canvas3d, overlayCanvas);

                // Make 2D overlay canvas transparent & layered above WebGL
                overlayCanvas.style.position = 'absolute';
                overlayCanvas.style.top = '0';
                overlayCanvas.style.left = '0';
                overlayCanvas.style.width = '100%';
                overlayCanvas.style.height = '100%';
                overlayCanvas.style.zIndex = '1';
                overlayCanvas.style.background = 'transparent';
                overlayCanvas.style.pointerEvents = 'none';
                overlayCanvas.setAttribute('role', 'img');
                overlayCanvas.setAttribute('aria-label', 'Arena de combate 2.5D de Smashturbanda');

                this.renderer = new THREE.WebGLRenderer({
                    canvas: this.canvas3d,
                    antialias: !this.isLite,
                    alpha: false,
                    stencil: false,
                    powerPreference: this.isLite ? 'default' : 'high-performance',
                    precision: this.isLite ? 'mediump' : 'highp'
                });
                const initialPR = this.isLite
                    ? Math.min(window.devicePixelRatio || 1, 0.78)
                    : Math.min(window.devicePixelRatio || 1, 1.5);
                this.renderer.setPixelRatio(initialPR);
                this.renderer.outputEncoding = THREE.sRGBEncoding;
                this.renderer.toneMapping = THREE.NoToneMapping;

                this.scene = new THREE.Scene();
                this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 220);
                this.camera.position.set(0, 2.2, 24);

                this.bank = new AssetBank();

                // Lights (updated per stage preset)
                this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x2e1a36, 0.95);
                this.scene.add(this.hemiLight);
                this.keyLight = new THREE.DirectionalLight(0xfff4e0, 1.15);
                this.keyLight.position.set(10, 18, 16);
                this.scene.add(this.keyLight);
                this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.55);
                this.rimLight.position.set(-14, 8, -12);
                this.scene.add(this.rimLight);

                // Root groups
                this.stageGroup = new THREE.Group();
                this.platformGroup = new THREE.Group();
                this.entityGroup = new THREE.Group();
                this.vfxGroup = new THREE.Group();
                this.scene.add(this.stageGroup, this.platformGroup, this.entityGroup, this.vfxGroup);

                // Dynamic state registries
                this.stageKey = null;
                this.animatedProps = [];
                this.ambientPoints = null;
                this.ambientVel = null;
                this.platformMeshes = new Map(); // platObj -> { group, main, crackOverlay, ghost, respawnBar, kind }
                this.fighterRigs = new Map();    // playerId -> rig
                this.projMeshes = new Map();     // projObj -> mesh/group
                this.itemMeshes = new Map();     // itemObj -> group
                this.pumaMeshes = new Map();     // pumaObj -> group
                this.bomberMeshes = new Map();   // bomberObj -> group
                this.damagePopups = [];          // { wx, wy, wz, text, color, life, maxLife, scale }

                // Reusable scratch containers to eliminate per-frame GC allocations
                this._activePlatforms = new Set();
                this._activeIds = new Set();
                this._activeProjs = new Set();
                this._activeItems = new Set();
                this._activePumas = new Set();
                this._activeBombers = new Set();
                this._tmpObj = new THREE.Object3D();
                this._tmpObj.rotation.order = 'ZYX';
                this._poolCursors = { p: 0, sw: 0, sl: 0, gh: 0, hs: 0, ko: 0 };

                // Camera state
                this.camPos = new THREE.Vector3(0, 2.2, 24);
                this.camLook = new THREE.Vector3(0, -0.3, 0);
                this.camRoll = 0;
                this.shakeMag = 0;
                this.shakeX = 0;
                this.shakeY = 0;
                this.screenFlash = 0;
                this.screenFlashColor = '#ffffff';
                this.lastRenderTime = performance.now();
                this.elapsed = 0;
                this._projVec = new THREE.Vector3();

                this.initPools();
                this.buildStageEnvironment('battlefield');

                // Handle WebGL context loss/restore cleanly
                this.canvas3d.addEventListener('webglcontextlost', (e) => {
                    e.preventDefault();
                    this.enabled = false;
                });
                this.canvas3d.addEventListener('webglcontextrestored', () => {
                    if (this.resolvedMode !== '2d') {
                        this.enabled = true;
                        this.stageKey = null;
                        this.resize(window.innerWidth, window.innerHeight);
                    }
                });

                this.enabled = true;
                this.resize(window.innerWidth, window.innerHeight);
            } catch (err) {
                console.warn('SmashRenderer25D initialization failed, using 2D fallback:', err);
                this.enabled = false;
            }
        }

        readSavedGraphicsMode() {
            try {
                const raw = localStorage.getItem('smashturbanda_settings');
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (parsed.graphicsMode) return parsed.graphicsMode;
                }
            } catch (e) {}
            return 'auto';
        }

        resolveGraphicsMode(mode) {
            if (mode === '2d' || mode === '25d_lite' || mode === '25d_high') return mode;
            return this.isMobile ? '25d_lite' : '25d_high';
        }

        setGraphicsMode(mode) {
            this.graphicsMode = mode || 'auto';
            const next = this.resolveGraphicsMode(this.graphicsMode);
            if (next === '2d') {
                this.resolvedMode = '2d';
                this.isLite = true;
                this.enabled = false;
                if (this.canvas3d) this.canvas3d.style.display = 'none';
                this.overlayCanvas.style.background = '';
                return;
            }
            if (this.renderer && this.canvas3d) {
                this.resolvedMode = next;
                this.isLite = (next === '25d_lite');
                this.canvas3d.style.display = 'block';
                this.overlayCanvas.style.background = 'transparent';
                this.enabled = true;
                this._lastW = 0;
                this._lastH = 0;
                this.stageKey = null;
                this.resize(window.innerWidth, window.innerHeight);
            }
            // If WebGL was never created because initial mode was '2d', page reload will initialize it cleanly.
        }

        stageMat(hex, opts = {}) {
            if (this.isLite) {
                return this.bank.basicMat(hex, opts);
            }
            return this.bank.toonMat(hex, opts);
        }

        resize(w, h) {
            if (!this.renderer || !this.camera) return;
            const rw = Math.max(1, Math.round(w));
            const rh = Math.max(1, Math.round(h));
            const effectivePR = this.isLite
                ? Math.min(window.devicePixelRatio || 1, 0.78)
                : Math.min(window.devicePixelRatio || 1, 1.5);
            if (
                Math.abs(rw - this._lastW) < 4 &&
                Math.abs(rh - this._lastH) < 4 &&
                Math.abs(effectivePR - this._lastEffectivePR) < 0.01
            ) {
                return;
            }
            this._lastW = rw;
            this._lastH = rh;
            this._lastEffectivePR = effectivePR;
            this.renderer.setPixelRatio(effectivePR);
            this.renderer.setSize(rw, rh, false);
            this.camera.aspect = rw / rh;
            this.camera.updateProjectionMatrix();
        }

        // ---------------------------------------------------------------------
        // VFX Pools (zero GC allocations during combat!)
        // ---------------------------------------------------------------------
        initPools() {
            const pGeo = this.bank.geo('vfx_oct', () => new THREE.OctahedronGeometry(0.18, 0));
            const sGeo = this.bank.geo('vfx_plane', () => new THREE.PlaneGeometry(1, 1));
            const rGeo = this.bank.geo('vfx_ring', () => new THREE.RingGeometry(0.76, 1.0, 28));
            const slashGeo = this.bank.geo('vfx_slash', () => new THREE.RingGeometry(0.75, 1.38, 16, 1, -Math.PI * 0.45, Math.PI * 0.9));
            const beamGeo = this.bank.geo('vfx_beam', () => new THREE.ConeGeometry(2.6, 22, 16, 1, true));

            this.particlePool = [];
            const maxParticles = this.isLite ? MAX_PARTICLES_MOBILE : MAX_PARTICLES;
            for (let i = 0; i < maxParticles; i++) {
                const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false });
                mat.userData.sharedMat = true;
                const mesh = new THREE.Mesh(pGeo, mat);
                mesh.userData.sharedGeo = true;
                mesh.visible = false;
                this.vfxGroup.add(mesh);
                this.particlePool.push({ mesh, mat, active: false, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, gravity: 0, life: 0, maxLife: 1, baseScale: 1, isSprite: false });
            }

            this.shockwavePool = [];
            for (let i = 0; i < MAX_SHOCKWAVES; i++) {
                const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
                mat.userData.sharedMat = true;
                const mesh = new THREE.Mesh(rGeo, mat);
                mesh.userData.sharedGeo = true;
                mesh.visible = false;
                this.vfxGroup.add(mesh);
                this.shockwavePool.push({ mesh, mat, active: false, life: 0, maxLife: 1, startR: 0.3, endR: 2.5 });
            }

            this.slashPool = [];
            for (let i = 0; i < MAX_SLASHES; i++) {
                const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
                mat.userData.sharedMat = true;
                const mesh = new THREE.Mesh(slashGeo, mat);
                mesh.userData.sharedGeo = true;
                mesh.visible = false;
                this.vfxGroup.add(mesh);
                this.slashPool.push({ mesh, mat, active: false, life: 0, maxLife: 1, rotSpeed: 0 });
            }

            this.ghostPool = [];
            const gGeo = this.bank.geo('vfx_ghost', () => new THREE.BoxGeometry(0.62, 0.92, 0.42));
            for (let i = 0; i < MAX_GHOSTS; i++) {
                const mat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.45, depthWrite: false });
                mat.userData.sharedMat = true;
                const mesh = new THREE.Mesh(gGeo, mat);
                mesh.userData.sharedGeo = true;
                mesh.visible = false;
                this.vfxGroup.add(mesh);
                this.ghostPool.push({ mesh, mat, active: false, life: 0, maxLife: 1 });
            }

            this.koBeamPool = [];
            for (let i = 0; i < MAX_KO_BEAMS; i++) {
                const mat = new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
                mat.userData.sharedMat = true;
                const mesh = new THREE.Mesh(beamGeo, mat);
                mesh.userData.sharedGeo = true;
                mesh.visible = false;
                this.vfxGroup.add(mesh);
                this.koBeamPool.push({ mesh, mat, active: false, life: 0, maxLife: 1 });
            }

            this.hitStarPool = [];
            for (let i = 0; i < MAX_HIT_STARS; i++) {
                const mat = new THREE.MeshBasicMaterial({ map: this.bank.hitStarTex, transparent: true, opacity: 1, depthWrite: false, depthTest: false });
                mat.userData.sharedMat = true;
                const mesh = new THREE.Mesh(sGeo, mat);
                mesh.userData.sharedGeo = true;
                mesh.visible = false;
                mesh.renderOrder = 20;
                this.vfxGroup.add(mesh);
                this.hitStarPool.push({ mesh, mat, active: false, life: 0, maxLife: 1, baseScale: 1 });
            }
        }

        acquirePoolSlot(pool, cursorKey) {
            const len = pool.length;
            let idx = this._poolCursors[cursorKey];
            for (let i = 0; i < len; i++) {
                const slot = pool[idx];
                idx = (idx + 1) % len;
                if (!slot.active) {
                    this._poolCursors[cursorKey] = idx;
                    return slot;
                }
            }
            const oldest = pool[this._poolCursors[cursorKey]];
            this._poolCursors[cursorKey] = (this._poolCursors[cursorKey] + 1) % len;
            return oldest;
        }

        spawnParticle(wx, wy, wz, vx, vy, vz, color, size, life, gravity = 0) {
            const p = this.acquirePoolSlot(this.particlePool, 'p');
            p.active = true;
            p.mesh.visible = true;
            p.mesh.position.set(wx, wy, wz);
            p.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            p.vx = vx; p.vy = vy; p.vz = vz;
            p.rx = (Math.random() - 0.5) * 10;
            p.ry = (Math.random() - 0.5) * 10;
            p.gravity = gravity;
            p.life = life;
            p.maxLife = life;
            p.baseScale = size;
            p.mat.color.set(color);
            p.mat.opacity = 1;
            p.mesh.scale.setScalar(size);
        }

        spawnBurst(wx, wy, color, count = 12, speed = 6, size = 1.0, gravity = 14) {
            const finalCount = this.isLite ? Math.max(2, Math.round(count * 0.4)) : count;
            for (let i = 0; i < finalCount; i++) {
                const a = Math.random() * Math.PI * 2;
                const sp = (0.35 + Math.random() * 0.85) * speed;
                const vz = (Math.random() - 0.35) * speed * 0.5;
                this.spawnParticle(
                    wx, wy, (Math.random() - 0.5) * 0.5,
                    Math.cos(a) * sp,
                    Math.sin(a) * sp + 1.8,
                    vz,
                    color,
                    size * (0.6 + Math.random() * 0.8),
                    0.32 + Math.random() * 0.35,
                    gravity
                );
            }
        }

        spawnShockwave(wx, wy, wz, color, startR = 0.25, endR = 2.2, life = 0.28, flat = false) {
            const sw = this.acquirePoolSlot(this.shockwavePool, 'sw');
            sw.active = true;
            sw.mesh.visible = true;
            sw.mesh.position.set(wx, wy, wz);
            sw.mesh.rotation.set(flat ? -Math.PI * 0.5 : 0, 0, Math.random() * Math.PI);
            sw.mat.color.set(color);
            sw.mat.opacity = 0.52;
            sw.life = life;
            sw.maxLife = life;
            sw.startR = startR;
            sw.endR = endR;
            sw.mesh.scale.setScalar(startR);
        }

        spawnSlash(wx, wy, facing, angle, color, scale = 1.0, life = 0.16) {
            const sl = this.acquirePoolSlot(this.slashPool, 'sl');
            sl.active = true;
            sl.mesh.visible = true;
            sl.mesh.position.set(wx, wy, 0.35);
            sl.mesh.scale.set(facing * scale, scale, 1);
            sl.mesh.rotation.set(0, 0, angle);
            sl.mat.color.set(color);
            sl.mat.opacity = 0.72;
            sl.life = life;
            sl.maxLife = life;
            sl.rotSpeed = facing * 4.2;
        }

        spawnGhost(wx, wy, w, h, color, life = 0.22) {
            const gh = this.acquirePoolSlot(this.ghostPool, 'gh');
            gh.active = true;
            gh.mesh.visible = true;
            gh.mesh.position.set(wx, wy, -0.08);
            gh.mesh.scale.set(w * S / 0.62, h * S / 0.92, 1);
            gh.mat.color.set(color);
            gh.mat.opacity = 0.5;
            gh.life = life;
            gh.maxLife = life;
        }

        spawnHitStar(wx, wy, size = 1.25) {
            const hs = this.acquirePoolSlot(this.hitStarPool, 'hs');
            hs.active = true;
            hs.mesh.visible = true;
            hs.mesh.position.set(wx, wy, 0.7);
            hs.mesh.rotation.z = Math.random() * Math.PI * 2;
            hs.baseScale = size;
            hs.mesh.scale.setScalar(size * 0.6);
            hs.mat.opacity = 1;
            hs.life = 0.16;
            hs.maxLife = 0.16;
        }

        spawnKOBeam(px, py, color) {
            const beam = this.acquirePoolSlot(this.koBeamPool, 'ko');
            const wx = toWX(clamp(px, -40, V_WIDTH + 40));
            const wy = toWY(clamp(py, -40, V_HEIGHT + 40));
            beam.active = true;
            beam.mesh.visible = true;
            beam.mat.color.set(color);
            beam.mat.opacity = 0.42;
            beam.life = 0.65;
            beam.maxLife = 0.65;

            // Point cone inward toward arena center
            const toCenterX = -wx;
            const toCenterY = -wy;
            const angle = Math.atan2(toCenterY, toCenterX);
            beam.mesh.position.set(wx + Math.cos(angle) * 8.2, wy + Math.sin(angle) * 8.2, 0.4);
            beam.mesh.rotation.set(0, 0, angle + Math.PI * 0.5);
            beam.mesh.scale.set(0.85, 0.75, 0.85);

            this.spawnShockwave(clamp(wx, -11, 11), clamp(wy, -7, 7), 0.5, color, 0.5, 5.5, 0.45, false);
            this.spawnBurst(clamp(wx, -11, 11), clamp(wy, -7, 7), color, 24, 12, 1.5, 10);
            this.spawnBurst(clamp(wx, -11, 11), clamp(wy, -7, 7), '#ffffff', 14, 10, 1.0, 4);
            this.addShake(0.45);
            this.screenFlash = 0.11;
            this.screenFlashColor = color;
        }

        addShake(amount) {
            if (this.reducedMotion) return;
            this.shakeMag = Math.min(0.85, Math.max(this.shakeMag, amount));
        }

        // Public hooks called optionally from game.js for exact VFX
        onExplosion(px, py, radius) {
            if (!this.enabled) return;
            const wx = toWX(px), wy = toWY(py);
            const r = Math.max(1.2, radius * S);
            this.spawnShockwave(wx, wy, 0.3, '#ffcc00', r * 0.15, r * 1.3, 0.32, false);
            this.spawnShockwave(wx, wy, 0.25, '#ff4500', r * 0.1, r * 0.95, 0.24, false);
            this.spawnBurst(wx, wy, '#ff6b00', 18, 8.5 + r * 2, 1.4, 8);
            this.spawnBurst(wx, wy, '#ffcc00', 12, 7.0 + r * 1.5, 1.0, 4);
            this.spawnBurst(wx, wy, '#475569', 8, 4.5, 1.5, -2.5);
            this.spawnHitStar(wx, wy, r * 0.9);
            this.addShake(clamp(r * 0.18, 0.18, 0.55));
        }

        onAttackSwing(p, w, h, offsetX, offsetY) {
            if (!this.enabled || !p) return;
            const cx = p.x + p.w * 0.5 + p.facing * (offsetX + w * 0.22);
            const cy = p.y + p.h * 0.45 + offsetY * 0.55;
            let angle = 0;
            if (offsetY < -20) angle = Math.PI * 0.42;
            else if (offsetY > 10) angle = -Math.PI * 0.38;
            else angle = (p.comboCount === 1 ? -0.3 : 0.2);

            const scale = Math.max(0.75, Math.min(1.5, Math.max(w, h) * S * 0.72));
            const color = (p.charData.name === 'Yone' && p.yoneSoulActive) ? '#c084fc' : p.charData.color;
            this.spawnSlash(toWX(cx), toWY(cy), p.facing, angle, color, scale, 0.15);
        }

        onKO(px, py, color, playerId) {
            if (!this.enabled) return;
            const rig = playerId ? this.fighterRigs.get(playerId) : null;
            if (rig) {
                if (this.elapsed - rig.lastKOTime < 0.25) return;
                rig.lastKOTime = this.elapsed;
            }
            this.spawnKOBeam(px, py, color);
        }

        onMatchStart(stageKey, game) {
            if (!this.enabled) return;
            this.clearDynamicEntities();
            this.buildStageEnvironment(stageKey);
            // Reset camera cleanly to arena framing
            this.camPos.set(0, 2.0, 23.5);
            this.camLook.set(0, -0.3, 0);
            this.camRoll = 0;
            this.shakeMag = 0;
            this.screenFlash = 0;
            this.damagePopups = [];
        }

        clearDynamicEntities() {
            const clearMap = (map, parent) => {
                map.forEach(entry => {
                    const obj = entry.root || entry.group || entry;
                    if (obj && obj.isObject3D) {
                        parent.remove(obj);
                        safeDisposeObject(obj);
                    }
                    if (entry.shadow) {
                        parent.remove(entry.shadow);
                        safeDisposeObject(entry.shadow);
                    }
                    if (entry.yoneBody) {
                        parent.remove(entry.yoneBody);
                        safeDisposeObject(entry.yoneBody);
                    }
                    if (entry.yoneTether) {
                        parent.remove(entry.yoneTether);
                        safeDisposeObject(entry.yoneTether);
                    }
                    if (entry.chain) {
                        parent.remove(entry.chain);
                        safeDisposeObject(entry.chain);
                    }
                    if (entry.chainGroup) {
                        parent.remove(entry.chainGroup);
                        safeDisposeObject(entry.chainGroup);
                    }
                    if (entry.blastRing) {
                        parent.remove(entry.blastRing);
                        safeDisposeObject(entry.blastRing);
                    }
                });
                map.clear();
            };
            clearMap(this.platformMeshes, this.platformGroup);
            clearMap(this.fighterRigs, this.entityGroup);
            clearMap(this.projMeshes, this.entityGroup);
            clearMap(this.itemMeshes, this.entityGroup);
            clearMap(this.pumaMeshes, this.entityGroup);
            clearMap(this.bomberMeshes, this.entityGroup);

            // Reset VFX pools
            [this.particlePool, this.shockwavePool, this.slashPool, this.ghostPool, this.koBeamPool, this.hitStarPool].forEach(pool => {
                if (!pool) return;
                pool.forEach(item => { item.active = false; item.mesh.visible = false; });
            });
        }

        // ---------------------------------------------------------------------
        // 9 Handcrafted 2.5D Stage Environments
        // ---------------------------------------------------------------------
        buildStageEnvironment(stageKey) {
            if (this.stageKey === stageKey && this.stageGroup.children.length > 0) return;
            this.stageKey = stageKey;

            // Dispose previous stage
            while (this.stageGroup.children.length > 0) {
                const child = this.stageGroup.children.pop();
                safeDisposeObject(child);
            }
            this.animatedProps = [];
            this.ambientPoints = null;
            this.ambientVel = null;

            // Sky dome backdrop plane (curved far background quad — super lightweight!)
            const skyTex = this.bank.getSkyTexture(stageKey, this.isLite);
            const skyGeo = new THREE.PlaneGeometry(118, 66);
            const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, depthWrite: false, fog: false });
            const skyMesh = new THREE.Mesh(skyGeo, skyMat);
            skyMesh.position.set(0, 1.5, -42);
            this.stageGroup.add(skyMesh);

            // Stage lighting & fog presets (clean matte cel-shading, calm contrast)
            const lighting = {
                battlefield: { hemiSky: 0x9489cc, hemiGnd: 0x1a0f2e, hemiInt: 0.44, keyCol: 0xf7e4c8, keyInt: 0.72, rimCol: 0x38bdf8, rimInt: 0.28, fogCol: 0x1a1233, fogNear: 40, fogFar: 112 },
                destination: { hemiSky: 0x5aaad4, hemiGnd: 0x120a24, hemiInt: 0.38, keyCol: 0xdbeafe, keyInt: 0.70, rimCol: 0xe11d48, rimInt: 0.30, fogCol: 0x0d071b, fogNear: 38, fogFar: 108 },
                moving:      { hemiSky: 0xdcc495, hemiGnd: 0x18202c, hemiInt: 0.42, keyCol: 0xf5d6a6, keyInt: 0.74, rimCol: 0x64a2c7, rimInt: 0.26, fogCol: 0x222b3a, fogNear: 38, fogFar: 104 },
                islands:     { hemiSky: 0xa8d5e5, hemiGnd: 0x0c4a6e, hemiInt: 0.46, keyCol: 0xf7f2e0, keyInt: 0.74, rimCol: 0x4da6cc, rimInt: 0.22, fogCol: 0x2682b0, fogNear: 42, fogFar: 118 },
                castle:      { hemiSky: 0x7c8aa3, hemiGnd: 0x1f111c, hemiInt: 0.42, keyCol: 0xecc492, keyInt: 0.72, rimCol: 0x747dc4, rimInt: 0.26, fogCol: 0x1a1326, fogNear: 36, fogFar: 102 },
                pyramid:     { hemiSky: 0xdcc088, hemiGnd: 0x451f0a, hemiInt: 0.44, keyCol: 0xf2dca6, keyInt: 0.76, rimCol: 0xa782c4, rimInt: 0.22, fogCol: 0x633018, fogNear: 40, fogFar: 110 },
                volcano:     { hemiSky: 0xd47e7e, hemiGnd: 0x2c070a, hemiInt: 0.40, keyCol: 0xe8a464, keyInt: 0.72, rimCol: 0xc2410c, rimInt: 0.34, fogCol: 0x260c10, fogNear: 36, fogFar: 102 },
                zeppelin:    { hemiSky: 0xb2d4e8, hemiGnd: 0x1e3a5f, hemiInt: 0.46, keyCol: 0xf5ecd0, keyInt: 0.74, rimCol: 0x4da6cc, rimInt: 0.24, fogCol: 0x2976a6, fogNear: 44, fogFar: 120 },
                temple:      { hemiSky: 0xdcd2aa, hemiGnd: 0x0d4f49, hemiInt: 0.44, keyCol: 0xf0e4c8, keyInt: 0.72, rimCol: 0x3f9f94, rimInt: 0.22, fogCol: 0x18544f, fogNear: 42, fogFar: 114 }
            };
            const L = lighting[stageKey] || lighting.battlefield;
            this.hemiLight.color.setHex(L.hemiSky);
            this.hemiLight.groundColor.setHex(L.hemiGnd);
            this.hemiLight.intensity = L.hemiInt;
            this.keyLight.color.setHex(L.keyCol);
            this.keyLight.intensity = L.keyInt;
            this.rimLight.color.setHex(L.rimCol);
            this.rimLight.intensity = L.rimInt;
            this.scene.background = new THREE.Color(L.fogCol);
            this.scene.fog = new THREE.Fog(L.fogCol, L.fogNear, L.fogFar);

            // Stage-specific low-poly 2.5D architecture
            const addCloudCluster = (x, y, z, scale, colorHex, speed = 0.25) => {
                const cg = new THREE.Group();
                const mat = this.stageMat(colorHex, { opacity: 0.9 });
                const puffGeo = this.bank.geo('bg_puff', () => new THREE.IcosahedronGeometry(1, 1));
                const offsets = this.isLite
                    ? [[-0.6, 0.05, 0, 1.05], [0.7, 0.1, -0.05, 0.92]]
                    : [[-1.3, -0.1, 0, 0.85], [-0.4, 0.35, 0.2, 1.15], [0.65, 0.2, -0.1, 1.05], [1.5, -0.15, 0, 0.78]];
                offsets.forEach(([ox, oy, oz, s]) => {
                    const m = new THREE.Mesh(puffGeo, mat);
                    m.userData.sharedGeo = true;
                    m.position.set(ox, oy, oz);
                    m.scale.set(s * 1.2, s * 0.72, s * 0.7);
                    cg.add(m);
                });
                cg.position.set(x, y, z);
                cg.scale.setScalar(scale);
                this.stageGroup.add(cg);
                this.animatedProps.push({ obj: cg, kind: 'cloud', baseX: x, speed, range: 36 });
            };

            if (stageKey === 'battlefield') {
                // Distant floating sanctuary islands framed cleanly along the flanks
                const islandCoords = [[-16.5, -2.6, -18, 1.15], [16.8, -1.8, -19, 1.25], [-12.5, 4.8, -26, 0.72], [13.2, 5.2, -28, 0.78]];
                islandCoords.forEach(([ix, iy, iz, sc]) => {
                    const g = new THREE.Group();
                    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.2, 0.6, 7), this.bank.toonMat(0x2b214d));
                    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2, 3.6, 7), this.bank.toonMat(0x181230));
                    cone.rotation.x = Math.PI;
                    cone.position.y = -2.1;
                    g.add(top, cone);
                    // Carved ruined arch monolith (dark stone with subtle golden rune band)
                    const archMat = this.bank.toonMat(0x2e2652);
                    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.1, 0.42), archMat);
                    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.1, 0.42), archMat);
                    const lint = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.34, 0.52), archMat);
                    pL.position.set(-0.62, 1.35, 0);
                    pR.position.set(0.62, 1.35, 0);
                    lint.position.set(0, 2.45, 0);
                    const rune = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.56), new THREE.MeshBasicMaterial({ color: 0xffcc00 }));
                    rune.position.set(0, 2.45, 0);
                    g.add(pL, pR, lint, rune);
                    g.position.set(ix, iy, iz);
                    g.scale.setScalar(sc);
                    this.stageGroup.add(g);
                    this.animatedProps.push({ obj: g, kind: 'float', baseY: iy, amp: 0.38, freq: 0.7 + sc * 0.25, phase: ix });
                });
                // Subtle giant glowing horizon rune ring framing center arena
                const ring = new THREE.Mesh(
                    new THREE.TorusGeometry(10.2, 0.09, 8, 64),
                    new THREE.MeshBasicMaterial({ color: 0xd4a942, transparent: true, opacity: 0.14 })
                );
                ring.position.set(0, 0.4, -22);
                this.stageGroup.add(ring);
                this.animatedProps.push({ obj: ring, kind: 'spinZ', speed: 0.06 });

                for (let i = 0; i < 6; i++) {
                    addCloudCluster(-22 + i * 8.6, -6.2 + (i % 2) * 1.4, -12 - (i % 2) * 9, 1.35 + (i % 2) * 0.45, 0x321e4f, 0.25 + i * 0.05);
                }
                this.addAmbientParticles(0xffcc00, 55, 28, 14, 0.18, 0.28);

            } else if (stageKey === 'destination') {
                // Cosmic concentric rotating orbital rings & floating crystal shards
                const rings = [
                    { r: 8.5, t: 0.14, col: 0x00ccff, z: -15, rx: 0.45, ry: 0.2, spd: 0.14 },
                    { r: 12.0, t: 0.1, col: 0xff0055, z: -18, rx: -0.35, ry: 0.3, spd: -0.1 },
                    { r: 16.5, t: 0.12, col: 0xffcc00, z: -24, rx: 0.18, ry: -0.2, spd: 0.06 }
                ];
                rings.forEach(cfg => {
                    const rm = new THREE.Mesh(
                        new THREE.TorusGeometry(cfg.r, cfg.t, 8, 56),
                        new THREE.MeshBasicMaterial({ color: cfg.col, transparent: true, opacity: 0.26 })
                    );
                    rm.position.set(0, -0.5, cfg.z);
                    rm.rotation.set(cfg.rx, cfg.ry, 0);
                    this.stageGroup.add(rm);
                    this.animatedProps.push({ obj: rm, kind: 'spinZ', speed: cfg.spd });
                });
                // Lower glowing grid plane
                const grid = new THREE.GridHelper(64, 24, 0x00ccff, 0x3b1f63);
                grid.position.set(0, -10.5, -6);
                grid.material.transparent = true;
                grid.material.opacity = 0.28;
                this.stageGroup.add(grid);

                // Floating dark monolith shards
                for (let i = 0; i < 8; i++) {
                    const a = (i / 8) * Math.PI * 2;
                    const shard = new THREE.Mesh(
                        new THREE.OctahedronGeometry(0.9 + (i % 3) * 0.35, 0),
                        this.bank.toonMat(i % 2 === 0 ? 0x1e1b4b : 0x312e81, { emissive: i % 2 === 0 ? 0x00ccff : 0xff0055, emissiveIntensity: 0.12 })
                    );
                    shard.scale.set(0.7, 2.2, 0.7);
                    shard.position.set(Math.cos(a) * 14.5, Math.sin(a) * 5.0 - 0.5, -14 - (i % 2) * 5);
                    this.stageGroup.add(shard);
                    this.animatedProps.push({ obj: shard, kind: 'float', baseY: shard.position.y, amp: 0.55, freq: 0.9, phase: i });
                }
                this.addAmbientParticles(0x67e8f9, 75, 32, 16, 0.16, 0.22);

            } else if (stageKey === 'moving') {
                // Giant rotating background clockwork gears!
                const makeGear = (outerR, teeth, col, z, x, y, spd) => {
                    const gg = new THREE.Group();
                    const mat = this.stageMat(col);
                    const rim = new THREE.Mesh(new THREE.TorusGeometry(outerR, outerR * 0.16, this.isLite ? 4 : 6, this.isLite ? 12 : 20), mat);
                    gg.add(rim);
                    const hub = new THREE.Mesh(new THREE.CylinderGeometry(outerR * 0.28, outerR * 0.28, 0.4, this.isLite ? 8 : 12), mat);
                    hub.rotation.x = Math.PI * 0.5;
                    gg.add(hub);
                    if (!this.isLite) {
                        for (let i = 0; i < teeth; i++) {
                            const a = (i / teeth) * Math.PI * 2;
                            const tMesh = new THREE.Mesh(new THREE.BoxGeometry(outerR * 0.22, outerR * 0.3, 0.35), mat);
                            tMesh.position.set(Math.cos(a) * outerR * 1.12, Math.sin(a) * outerR * 1.12, 0);
                            tMesh.rotation.z = a;
                            gg.add(tMesh);
                        }
                    }
                    gg.position.set(x, y, z);
                    this.stageGroup.add(gg);
                    this.animatedProps.push({ obj: gg, kind: 'spinZ', speed: spd });
                };
                makeGear(4.2, 12, 0x334155, -16, -9, -1.5, 0.22);
                makeGear(2.8, 9, 0x475569, -14, -4.2, -3.2, -0.34);
                makeGear(5.0, 14, 0x2c3647, -18, 9.5, 1.0, -0.18);
                makeGear(2.3, 8, 0x854d0e, -13, 12.0, -3.8, 0.45);
                // Guide rails behind the central moving platform
                const railMat = this.bank.toonMat(0x5b9ab8);
                [-3.2, 3.2].forEach(rx => {
                    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 6.2, 8), railMat);
                    rail.position.set(rx, 1.8, -1.4);
                    this.stageGroup.add(rail);
                });
                this.addAmbientParticles(0xfbbf24, 42, 26, 12, 0.16, 0.45);

            } else if (stageKey === 'islands') {
                // Tropical ocean below with subtle shimmering surface + distant volcano silhouettes + palm trees behind main islands
                const oceanGeo = new THREE.PlaneGeometry(140, 60, 16, 4);
                const oceanMat = this.bank.toonMat(0x0d6f9e);
                const ocean = new THREE.Mesh(oceanGeo, oceanMat);
                ocean.rotation.x = -Math.PI * 0.5;
                ocean.position.set(0, -6.2, -14);
                this.stageGroup.add(ocean);
                this.animatedProps.push({ obj: ocean, kind: 'bob', baseY: -6.2, amp: 0.18, freq: 1.1 });

                // White foam strip
                const foam = new THREE.Mesh(new THREE.PlaneGeometry(140, 2.2), new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.35 }));
                foam.rotation.x = -Math.PI * 0.5;
                foam.position.set(0, -6.05, -2.5);
                this.stageGroup.add(foam);

                // Distant tropical mountains
                [[-15, -6, -24, 7.5], [16, -6, -28, 9.5], [1, -6, -32, 6.5]].forEach(([mx, my, mz, mh]) => {
                    const mtn = new THREE.Mesh(new THREE.ConeGeometry(mh * 0.9, mh, 6), this.bank.toonMat(0x0f766e));
                    mtn.position.set(mx, my + mh * 0.45, mz);
                    this.stageGroup.add(mtn);
                });

                // Stylized palm trees behind left/right islands (z < -2.3 so never blocking fighters!)
                const addPalm = (x, y, z, lean) => {
                    const pg = new THREE.Group();
                    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6), this.bank.toonMat(0x92400e));
                    trunk.position.y = 1.6;
                    trunk.rotation.z = lean;
                    pg.add(trunk);
                    const topX = -Math.sin(lean) * 1.5;
                    const leafCount = this.isLite ? 3 : 5;
                    for (let i = 0; i < leafCount; i++) {
                        const a = (i / leafCount) * Math.PI * 2;
                        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.0, 4), this.stageMat(0x22c55e));
                        leaf.position.set(topX + Math.cos(a) * 0.7, 3.0, Math.sin(a) * 0.6);
                        leaf.rotation.z = -Math.cos(a) * 1.15;
                        leaf.rotation.x = Math.sin(a) * 0.8;
                        pg.add(leaf);
                    }
                    pg.position.set(x, y, z);
                    this.stageGroup.add(pg);
                    this.animatedProps.push({ obj: pg, kind: 'swayZ', amp: 0.04, freq: 1.5, phase: x });
                };
                addPalm(-8.6, -3.2, -2.5, 0.14);
                addPalm(-5.0, -3.2, -2.8, -0.08);
                addPalm(5.2, -3.2, -2.6, 0.1);
                addPalm(8.8, -3.2, -2.7, -0.15);

                for (let i = 0; i < 5; i++) {
                    addCloudCluster(-18 + i * 9, 4.5 + (i % 2) * 2.2, -16 - (i % 2) * 5, 1.5, 0xf8fafc, 0.4);
                }
                this.addAmbientParticles(0xffffff, 28, 28, 12, 0.14, 0.15);

            } else if (stageKey === 'castle') {
                // Distant towering castle silhouette, battlements, glowing arched windows, flickering braziers
                const keepMat = this.bank.toonMat(0x1f1d36);
                const keep = new THREE.Mesh(new THREE.BoxGeometry(10.5, 13, 2.5), keepMat);
                keep.position.set(0, -1.5, -15);
                this.stageGroup.add(keep);

                [-6.8, 6.8].forEach(tx => {
                    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.2, 16, 8), keepMat);
                    tower.position.set(tx, -0.5, -14);
                    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.5, 4.2, 8), this.bank.toonMat(0x7f1d1d));
                    roof.position.set(tx, 9.6, -14);
                    this.stageGroup.add(tower, roof);
                });

                // Glowing warm arched windows
                const winMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
                [-3.2, 0, 3.2].forEach(wx => {
                    const w = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.2), winMat);
                    w.position.set(wx, 1.2, -13.65);
                    this.stageGroup.add(w);
                });
                // Battlement braziers just behind main bridge
                [-7.5, 7.5].forEach(bx => {
                    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 1.4, 6), this.bank.toonMat(0x334155));
                    post.position.set(bx, -2.7, -2.6);
                    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshBasicMaterial({ color: 0xff6b00 }));
                    flame.position.set(bx, -1.75, -2.6);
                    this.stageGroup.add(post, flame);
                    this.animatedProps.push({ obj: flame, kind: 'flicker', phase: bx });
                });
                this.addAmbientParticles(0xf59e0b, 38, 26, 12, 0.14, 0.55);

            } else if (stageKey === 'pyramid') {
                // Iconic stepped Sun Pyramid rising behind the arena + desert dunes + obelisks
                const pyrMat = this.bank.toonMat(0x9a622a);
                for (let step = 0; step < 5; step++) {
                    const size = 18 - step * 3.1;
                    const slab = new THREE.Mesh(new THREE.BoxGeometry(size, 2.2, 5.0), pyrMat);
                    slab.position.set(-2.5, -5.8 + step * 2.1, -18);
                    this.stageGroup.add(slab);
                }
                const cap = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.4, 4), this.bank.toonMat(0xc99c2e));
                cap.rotation.y = Math.PI * 0.25;
                cap.position.set(-2.5, 5.0, -18);
                this.stageGroup.add(cap);
                // Side dunes
                const duneMat = this.bank.toonMat(0xb45309);
                [-14, 14].forEach((dx, i) => {
                    const dune = new THREE.Mesh(new THREE.SphereGeometry(9, 10, 6), duneMat);
                    dune.scale.set(1.8, 0.55, 0.9);
                    dune.position.set(dx, -9.2 - i, -16);
                    this.stageGroup.add(dune);
                });
                // Right elevator guide beam
                const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 6.2, 8), new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0.45 }));
                beam.position.set(toWX(1000), 0.9, -1.2);
                this.stageGroup.add(beam);
                this.addAmbientParticles(0xfde68a, 45, 28, 12, 0.14, 0.25);

            } else if (stageKey === 'volcano') {
                // Shimmering molten lava sea far below + jagged basalt peaks + glowing fissures
                const lava = new THREE.Mesh(
                    new THREE.PlaneGeometry(140, 60),
                    new THREE.MeshBasicMaterial({ color: 0xb8380b })
                );
                lava.rotation.x = -Math.PI * 0.5;
                lava.position.set(0, -6.6, -12);
                this.stageGroup.add(lava);
                this.animatedProps.push({ obj: lava, kind: 'bob', baseY: -6.6, amp: 0.22, freq: 1.4 });

                const crustMat = this.bank.toonMat(0x27161e);
                [[-15, -1, -18, 8, 13], [14, -2, -20, 9, 12], [-5, -3, -25, 11, 16], [6, -3, -26, 10, 14]].forEach(([vx, vy, vz, vr, vh]) => {
                    const peak = new THREE.Mesh(new THREE.ConeGeometry(vr, vh, 6), crustMat);
                    peak.position.set(vx, vy, vz);
                    this.stageGroup.add(peak);
                });
                // Chains behind elevator platforms
                const chainMat = this.bank.toonMat(0x52525b);
                [toWX(225), toWX(975)].forEach(cx => {
                    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 9.0, 6), chainMat);
                    chain.position.set(cx, 1.5, -1.3);
                    this.stageGroup.add(chain);
                });
                this.addAmbientParticles(0xff6b00, 70, 28, 15, 0.2, 1.35);

            } else if (stageKey === 'zeppelin') {
                // Massive airship balloon silhouette with smooth curved painted stripe + brass gondola keel!
                const balloonTexCanvas = document.createElement('canvas');
                balloonTexCanvas.width = 512; balloonTexCanvas.height = 256;
                const bg = balloonTexCanvas.getContext('2d');
                bg.fillStyle = '#991b1b';
                bg.fillRect(0, 0, 512, 256);
                bg.fillStyle = '#fef3c7';
                bg.fillRect(0, 96, 512, 56);
                bg.fillStyle = '#d9a429';
                bg.fillRect(0, 90, 512, 10);
                bg.fillRect(0, 150, 512, 10);
                bg.strokeStyle = 'rgba(0,0,0,0.18)';
                bg.lineWidth = 4;
                for (let x = 0; x < 512; x += 64) { bg.beginPath(); bg.moveTo(x, 0); bg.lineTo(x, 256); bg.stroke(); }
                const bTex = new THREE.CanvasTexture(balloonTexCanvas);
                bTex.encoding = THREE.sRGBEncoding;

                const balloon = new THREE.Mesh(
                    new THREE.SphereGeometry(9.5, 24, 14),
                    new THREE.MeshToonMaterial({ map: bTex, gradientMap: this.bank.toonGradient })
                );
                balloon.scale.set(1.75, 0.55, 0.45);
                balloon.position.set(0, 6.0, -14);
                this.stageGroup.add(balloon);

                // Brass rib band around center of balloon
                const rib = new THREE.Mesh(
                    new THREE.TorusGeometry(5.22, 0.16, 6, 28),
                    this.bank.toonMat(0xd9a429)
                );
                rib.scale.set(1.0, 1.0, 0.85);
                rib.rotation.y = Math.PI * 0.5;
                rib.position.set(0, 6.0, -14);
                this.stageGroup.add(rib);
                // Spinning brass propellers at bow & stern depth
                const makeProp = (x, y, z) => {
                    const pg = new THREE.Group();
                    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.5, 8), this.bank.toonMat(0xd9a429));
                    hub.rotation.x = Math.PI * 0.5;
                    pg.add(hub);
                    for (let i = 0; i < 4; i++) {
                        const bl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.0, 0.14), this.bank.toonMat(0x475569));
                        bl.rotation.z = (i / 4) * Math.PI * 2;
                        pg.add(bl);
                    }
                    pg.position.set(x, y, z);
                    this.stageGroup.add(pg);
                    this.animatedProps.push({ obj: pg, kind: 'spinZ', speed: 7.5 });
                };
                makeProp(-10.5, -2.5, -4.5);
                makeProp(10.5, -2.5, -4.5);

                // Scrolling rushing clouds below to sell forward motion
                for (let i = 0; i < 9; i++) {
                    addCloudCluster(-20 + i * 5.2, -5.8 - (i % 3) * 1.4, -7 - (i % 3) * 6, 1.55 + (i % 2) * 0.4, 0xf1f5f9, 3.8 + (i % 3) * 1.4);
                }
                this.addAmbientParticles(0xe0f2fe, 35, 30, 12, 0.15, 0.1);

            } else if (stageKey === 'temple') {
                // Cloud sea below + grand Greek/sky sanctuary colonnade behind!
                const colMat = this.bank.toonMat(0xe7e5e4);
                const goldMat = this.bank.toonMat(0xbfa054);
                for (let i = -3; i <= 3; i++) {
                    const cx = i * 3.1;
                    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, 10.5, 8), colMat);
                    pillar.position.set(cx, -0.8, -14);
                    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.4, 1.3), goldMat);
                    cap.position.set(cx, 4.6, -14);
                    this.stageGroup.add(pillar, cap);
                }
                const lintel = new THREE.Mesh(new THREE.BoxGeometry(22.5, 0.95, 1.8), colMat);
                lintel.position.set(0, 5.2, -14);
                this.stageGroup.add(lintel);

                // Floating golden lanterns drifting calmly
                for (let i = 0; i < 6; i++) {
                    const lan = new THREE.Mesh(
                        new THREE.OctahedronGeometry(0.38, 0),
                        new THREE.MeshBasicMaterial({ color: 0xfde047 })
                    );
                    lan.position.set(-10 + i * 4, 2.2 + (i % 2) * 2.2, -5.5 - (i % 2) * 3);
                    this.stageGroup.add(lan);
                    this.animatedProps.push({ obj: lan, kind: 'float', baseY: lan.position.y, amp: 0.45, freq: 1.0, phase: i * 1.4 });
                }
                for (let i = 0; i < 8; i++) {
                    addCloudCluster(-20 + i * 6.0, -5.4 - (i % 2) * 0.9, -9 - (i % 3) * 5, 1.65, 0xfef3c7, 0.45);
                }
                this.addAmbientParticles(0xfef08a, 45, 28, 12, 0.16, 0.28);
            }
        }

        addAmbientParticles(colorHex, count, spreadX, spreadY, size, riseSpeed) {
            if (this.isLite) return;
            const pos = new Float32Array(count * 3);
            const vel = new Float32Array(count);
            for (let i = 0; i < count; i++) {
                pos[i * 3] = (Math.random() - 0.5) * spreadX;
                pos[i * 3 + 1] = (Math.random() - 0.5) * spreadY;
                pos[i * 3 + 2] = -3 - Math.random() * 14;
                vel[i] = (0.5 + Math.random() * 0.9) * riseSpeed;
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            const mat = new THREE.PointsMaterial({
                color: colorHex,
                size: size * 0.72,
                map: this.bank.softCircle,
                transparent: true,
                opacity: 0.28,
                depthWrite: false
            });
            this.ambientPoints = new THREE.Points(geo, mat);
            this.ambientVel = vel;
            this.stageGroup.add(this.ambientPoints);
        }

        // ---------------------------------------------------------------------
        // Stage Platform Sync (Duro, Traspasable, Rompible, Terranova Walls)
        // ---------------------------------------------------------------------
        getPlatformTheme(stageKey) {
            const map = {
                battlefield: { tex: 'marble', trim: 0x52569c, semiTrim: 0xc29b42, under: 0x261d45 },
                destination: { tex: 'obsidian', trim: 0x2987a8, semiTrim: 0xb32955, under: 0x161229 },
                moving:      { tex: 'steel', trim: 0xb88128, semiTrim: 0x458ab3, under: 0x1f2937 },
                islands:     { tex: 'grass', trim: 0x3a8754, semiTrim: 0xc29b42, under: 0x5c4028 },
                castle:      { tex: 'brick', trim: 0x64748b, semiTrim: 0xb88128, under: 0x2c2430 },
                pyramid:     { tex: 'sandstone', trim: 0xb89332, semiTrim: 0xb8662c, under: 0x784a1b },
                volcano:     { tex: 'basaltLava', trim: 0xb0421c, semiTrim: 0xb88d32, under: 0x23131b },
                zeppelin:    { tex: 'woodDeck', trim: 0xb38e37, semiTrim: 0x458ab3, under: 0x4b2a14 },
                temple:      { tex: 'templeMarble', trim: 0x2d8a81, semiTrim: 0xc29b42, under: 0x7d786f }
            };
            return map[stageKey] || map.battlefield;
        }

        createPlatformEntry(plat) {
            const group = new THREE.Group();
            const theme = this.getPlatformTheme(this.stageKey);
            const pw = Math.max(0.2, plat.w * S);
            const ph = Math.max(0.18, plat.h * S);
            const isSemi = plat.terrainType === 'traspasable';
            const isBreak = plat.terrainType === 'rompible';
            const isWall = !!plat.isWall;

            const zDepth = isSemi ? 2.4 : (isBreak ? 3.0 : (isWall ? 2.2 : 4.2));
            const entry = { group, kind: isWall ? 'wall' : (isBreak ? 'break' : (isSemi ? 'semi' : 'solid')), zDepth, wasBroken: !!plat.broken };

            const outlinePlat = this.isLite ? 0 : 0.012;
            const deckMatFactory = (tex) => this.isLite
                ? new THREE.MeshBasicMaterial({ map: tex })
                : new THREE.MeshToonMaterial({ map: tex, gradientMap: this.bank.toonGradient });
            if (isWall) {
                // Terranova chiseled earth pillar
                const geo = this.bank.geo('plat_unit_box', () => new THREE.BoxGeometry(1, 1, 1));
                const mat = this.isLite
                    ? new THREE.MeshBasicMaterial({ map: this.bank.getSurfaceTexture('sandstone'), color: 0xa16207 })
                    : new THREE.MeshToonMaterial({
                        map: this.bank.getSurfaceTexture('sandstone'),
                        color: 0xa16207,
                        gradientMap: this.bank.toonGradient
                    });
                const main = makeToonMesh(geo, mat, this.bank, this.isLite ? 0 : 0.03);
                main.userData.sharedGeo = true;
                group.add(main);
                const cap = new THREE.Mesh(
                    this.bank.geo('wall_cap', () => new THREE.BoxGeometry(1.08, 0.14, 1.06)),
                    this.stageMat(0xc99c2e)
                );
                cap.userData.sharedGeo = true;
                group.add(cap);
                entry.main = main;
                entry.cap = cap;
                this.spawnBurst(toWX(plat.x + plat.w * 0.5), toWY(plat.y + plat.h), '#a16207', 10, 4.5, 0.9, 14);
            } else if (isBreak) {
                const tex = this.bank.getSurfaceTexture('brick');
                const geo = new THREE.BoxGeometry(pw, ph, zDepth);
                const mat = deckMatFactory(tex);
                const main = makeToonMesh(geo, mat, this.bank, this.isLite ? 0 : 0.015);
                group.add(main);
                // Front edge matte amber seam (keeps brick top surface visible!)
                const trim = new THREE.Mesh(
                    new THREE.BoxGeometry(pw + 0.1, 0.08, 0.14),
                    this.stageMat(0xc98a2e)
                );
                trim.position.set(0, ph * 0.5 - 0.02, zDepth * 0.5 + 0.04);
                group.add(trim);
                // Ghost wireframe shown when broken & respawning
                const ghost = new THREE.Mesh(
                    new THREE.BoxGeometry(pw, ph, zDepth),
                    new THREE.MeshBasicMaterial({ color: 0xfbbf24, wireframe: true, transparent: true, opacity: 0.42 })
                );
                ghost.visible = false;
                group.add(ghost);
                entry.main = main;
                entry.mat = mat;
                entry.trim = trim;
                entry.ghost = ghost;
            } else if (isSemi) {
                // Sleek floating pass-through deck with crisp trim & glowing underside strip
                const geo = new THREE.BoxGeometry(pw, ph + 0.1, zDepth);
                const mat = this.stageMat(plat.moving ? 0x263449 : 0x334155, { opacity: 0.96 });
                const main = makeToonMesh(geo, mat, this.bank, this.isLite ? 0 : 0.02);
                group.add(main);
                const trimCol = plat.moving ? 0x4599bf : theme.semiTrim;
                const edgeMat = this.stageMat(trimCol);
                const trim = new THREE.Mesh(
                    new THREE.BoxGeometry(pw + 0.12, 0.09, 0.14),
                    edgeMat
                );
                trim.position.set(0, (ph + 0.1) * 0.5 - 0.02, zDepth * 0.5 + 0.04);
                group.add(trim);
                // Clean matte back edge rail
                const backRail = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.12, 0.09, 0.1), edgeMat);
                backRail.position.set(0, (ph + 0.1) * 0.5 - 0.02, -zDepth * 0.5 - 0.02);
                group.add(backRail);
                // Subtle underside strip so semi-solid platforms read cleanly
                const underGlow = new THREE.Mesh(
                    new THREE.BoxGeometry(pw * 0.62, 0.06, 0.24),
                    this.bank.basicMat(trimCol, { opacity: 0.32 })
                );
                underGlow.position.set(0, -(ph + 0.1) * 0.5 - 0.06, 0);
                group.add(underGlow);
            } else {
                // Solid main stage platform with exposed textured top deck & crisp beveled trim!
                const tex = this.bank.getSurfaceTexture(theme.tex);
                const sideMat = deckMatFactory(tex);
                let deckMat = sideMat;
                if (this.stageKey === 'islands') {
                    const grassTopMat = deckMatFactory(this.bank.getSurfaceTexture('grassTop'));
                    deckMat = [sideMat, sideMat, grassTopMat, sideMat, sideMat, sideMat];
                }
                const deck = makeToonMesh(new THREE.BoxGeometry(pw, ph, zDepth), deckMat, this.bank, outlinePlat);
                group.add(deck);

                // Clean matte beveled rim bars (no harsh neon strips, keeps textured top deck clean!)
                const trimMat = this.bank.toonMat(theme.trim);
                const frontBar = new THREE.Mesh(
                    new THREE.BoxGeometry(pw + 0.14, 0.13, 0.14),
                    trimMat
                );
                frontBar.position.set(0, ph * 0.5 - 0.05, zDepth * 0.5 + 0.05);
                group.add(frontBar);

                const backBar = new THREE.Mesh(
                    new THREE.BoxGeometry(pw + 0.14, 0.13, 0.12),
                    trimMat
                );
                backBar.position.set(0, ph * 0.5 - 0.05, -zDepth * 0.5 - 0.04);
                group.add(backBar);

                // Tapered 3D rocky / architectural underside hull
                const hullH = Math.min(4.2, Math.max(2.0, pw * 0.2));
                const hullGeo = new THREE.CylinderGeometry(pw * 0.5, pw * 0.22, hullH, 4);
                hullGeo.rotateY(Math.PI * 0.25);
                const hull = new THREE.Mesh(hullGeo, this.bank.toonMat(theme.under));
                hull.scale.set(1.36, 1.0, zDepth / (pw * 0.85));
                hull.position.y = -ph * 0.5 - hullH * 0.5;
                group.add(hull);

                // Stage edge decorative glowing corner beacons (helps players judge ledge grabs/recovery!)
                [-pw * 0.5 - 0.04, pw * 0.5 + 0.04].forEach(ex => {
                    const beacon = new THREE.Mesh(
                        new THREE.BoxGeometry(0.24, ph + 0.14, zDepth + 0.2),
                        trimMat
                    );
                    beacon.position.set(ex, 0.02, 0);
                    group.add(beacon);
                });
            }

            this.platformGroup.add(group);
            return entry;
        }

        syncPlatforms(platforms) {
            const activeSet = this._activePlatforms;
            activeSet.clear();
            for (let i = 0; i < platforms.length; i++) activeSet.add(platforms[i]);
            // Remove gone platforms (e.g. expired Terranova walls)
            this.platformMeshes.forEach((entry, platObj) => {
                if (!activeSet.has(platObj)) {
                    this.platformGroup.remove(entry.group);
                    safeDisposeObject(entry.group);
                    this.platformMeshes.delete(platObj);
                }
            });

            platforms.forEach(plat => {
                let entry = this.platformMeshes.get(plat);
                if (!entry) {
                    entry = this.createPlatformEntry(plat);
                    this.platformMeshes.set(plat, entry);
                }

                const cx = toWX(plat.x + plat.w * 0.5);
                const cy = toWY(plat.y + plat.h * 0.5);

                if (entry.kind === 'wall') {
                    const pw = Math.max(0.15, plat.w * S);
                    const ph = Math.max(0.05, plat.h * S);
                    entry.group.position.set(cx, cy, 0);
                    entry.main.scale.set(pw, ph, entry.zDepth);
                    entry.cap.scale.set(pw, 1, entry.zDepth);
                    entry.cap.position.y = ph * 0.5;
                    entry.group.visible = plat.h > 2;
                } else {
                    entry.group.position.set(cx, cy, 0);
                    if (entry.kind === 'break') {
                        const isBroken = !!plat.broken;
                        if (isBroken && !entry.wasBroken) {
                            this.spawnBurst(cx, cy, '#78716c', 18, 8.5, 1.35, 16);
                            this.spawnShockwave(cx, cy, 0.3, '#f59e0b', 0.3, 2.5, 0.3, false);
                            this.addShake(0.28);
                        } else if (!isBroken && entry.wasBroken) {
                            this.spawnShockwave(cx, cy, 0.25, '#fbbf24', 2.4, 0.2, 0.32, false);
                        }
                        entry.wasBroken = isBroken;
                        entry.main.visible = !isBroken;
                        entry.trim.visible = !isBroken;
                        entry.ghost.visible = isBroken;
                        if (!isBroken) {
                            const hpRatio = (plat.hp !== undefined && plat.maxHp) ? plat.hp / plat.maxHp : 1.0;
                            const targetTex = this.bank.getSurfaceTexture(hpRatio < 0.55 ? 'brickCracked' : 'brick');
                            if (entry.mat.map !== targetTex) {
                                entry.mat.map = targetTex;
                                entry.mat.needsUpdate = true;
                            }
                            entry.trim.material.color.setHex(hpRatio < 0.5 ? 0xff4500 : 0xf59e0b);
                        } else {
                            entry.ghost.material.opacity = 0.22 + 0.18 * Math.sin(this.elapsed * 8);
                        }
                    }
                }
            });
        }

        // ---------------------------------------------------------------------
        // Articulated Cel-Shaded 3D Fighter Rigs (All 10 Characters!)
        // ---------------------------------------------------------------------
        createFighterRig(p, idx) {
            const cName = p.charData.name;
            const mainHex = new THREE.Color(p.charData.color).multiplyScalar(0.84).getHex();
            const altHex = new THREE.Color(p.charData.colorAlt).multiplyScalar(0.82).getHex();
            const slotColor = PLAYER_COLORS[idx % PLAYER_COLORS.length];
            const slotHex = new THREE.Color(slotColor).getHex();

            const pw = p.w * S;
            const ph = p.h * S;

            const root = new THREE.Group();
            const tiltGroup = new THREE.Group();
            const yawGroup = new THREE.Group();
            tiltGroup.add(yawGroup);
            root.add(tiltGroup);

            const mainMat = this.bank.toonMat(mainHex, { unique: true }); // Unique so we can flash white on hit!
            const altMat = this.bank.toonMat(altHex, { unique: true });
            const darkMat = this.bank.toonMat(0x1e293b);
            const metalMat = this.bank.toonMat(0xcbd5e1);

            // Body / Torso proportions by character archetype
            const torsoW = pw * (cName === 'Gordo' || cName === 'Sett' || cName === 'Blitzcrank' ? 0.94 : 0.78);
            const torsoH = ph * 0.44;
            const torsoD = pw * 0.58;

            const bodyPivot = new THREE.Group();
            bodyPivot.position.y = ph * 0.46;
            yawGroup.add(bodyPivot);

            const torsoGeo = (cName === 'Gordo' || cName === 'Bomberman')
                ? new THREE.SphereGeometry(torsoW * 0.58, 10, 8)
                : new THREE.BoxGeometry(torsoW, torsoH, torsoD);
            const torso = makeToonMesh(torsoGeo, mainMat, this.bank, 0.08);
            if (cName === 'Gordo') torso.scale.set(1.06, 0.96, 0.92);
            bodyPivot.add(torso);

            // Belt / sash accent
            const belt = new THREE.Mesh(
                new THREE.BoxGeometry(torsoW * 1.06, ph * 0.08, torsoD * 1.06),
                altMat
            );
            belt.position.y = -torsoH * 0.3;
            bodyPivot.add(belt);

            // Legs
            const legGeo = new THREE.BoxGeometry(pw * 0.24, ph * 0.26, pw * 0.26);
            const leftLeg = new THREE.Group();
            const rightLeg = new THREE.Group();
            leftLeg.position.set(0, ph * 0.26, torsoD * 0.28);
            rightLeg.position.set(0, ph * 0.26, -torsoD * 0.28);
            const llMesh = makeToonMesh(legGeo, altMat, this.bank, 0.08);
            llMesh.position.y = -ph * 0.13;
            const rlMesh = makeToonMesh(legGeo, altMat, this.bank, 0.08);
            rlMesh.position.y = -ph * 0.13;
            const bootGeo = new THREE.BoxGeometry(pw * 0.32, ph * 0.12, pw * 0.28);
            const lBoot = makeToonMesh(bootGeo, darkMat, this.bank, 0.06);
            lBoot.position.set(pw * 0.06, -ph * 0.24, 0);
            const rBoot = makeToonMesh(bootGeo, darkMat, this.bank, 0.06);
            rBoot.position.set(pw * 0.06, -ph * 0.24, 0);
            leftLeg.add(llMesh, lBoot);
            rightLeg.add(rlMesh, rBoot);
            yawGroup.add(leftLeg, rightLeg);

            // Arms
            const armGeo = new THREE.BoxGeometry(pw * 0.21, ph * 0.32, pw * 0.21);
            const leftArm = new THREE.Group();
            const rightArm = new THREE.Group();
            leftArm.position.set(0, torsoH * 0.34, torsoD * 0.62);
            rightArm.position.set(0, torsoH * 0.34, -torsoD * 0.62);
            const laMesh = makeToonMesh(armGeo, mainMat, this.bank, 0.08);
            laMesh.position.y = -ph * 0.14;
            const raMesh = makeToonMesh(armGeo, mainMat, this.bank, 0.08);
            raMesh.position.y = -ph * 0.14;
            leftArm.add(laMesh);
            rightArm.add(raMesh);
            bodyPivot.add(leftArm, rightArm);

            // Head group (holds either real transparent face cutout anchored at neck OR sculpted helmet/visor!)
            const headGroup = new THREE.Group();
            headGroup.position.set(0, ph * 0.92, 0);
            tiltGroup.add(headGroup);

            const headRadius = Math.max(0.27, pw * 0.45);
            // Subtle neck/collar cylinder joining shoulders cleanly into head cutout
            const neck = new THREE.Mesh(
                new THREE.CylinderGeometry(pw * 0.19, pw * 0.23, ph * 0.14, 8),
                altMat
            );
            neck.position.set(0, -ph * 0.18, 0);
            headGroup.add(neck);

            const headBacking = makeToonMesh(
                new THREE.SphereGeometry(headRadius * 0.92, 12, 10),
                altMat,
                this.bank,
                0.08
            );
            headGroup.add(headBacking);

            // Chin-anchored full transparent cutout plane (Unit plane shifted so bottom sits at y = 0!)
            const faceGeo = new THREE.PlaneGeometry(1, 1);
            faceGeo.translate(0, 0.5, 0);
            const faceDisc = new THREE.Mesh(
                faceGeo,
                new THREE.MeshBasicMaterial({
                    color: 0xffffff,
                    transparent: true,
                    alphaTest: 0.22,
                    side: THREE.DoubleSide
                })
            );
            faceDisc.position.set(0, -ph * 0.22, 0.12);
            faceDisc.visible = false;
            headGroup.add(faceDisc);

            // Fallback sleek anime visor (shown when player name has no photo!)
            const visor = new THREE.Mesh(
                new THREE.BoxGeometry(headRadius * 1.1, headRadius * 0.42, headRadius * 0.35),
                new THREE.MeshBasicMaterial({ color: slotHex })
            );
            visor.position.set(0, 0.03, headRadius * 0.96);
            headGroup.add(visor);

            // Character-specific silhouettes, armor, wings, weapons & props!
            const weaponGroup = new THREE.Group();
            weaponGroup.position.set(0, -ph * 0.24, 0);
            leftArm.add(weaponGroup); // Front/foreground arm in 3/4 view!

            let leftWing = null, rightWing = null, cape = null, antennaGroup = null;

            if (cName === 'Mago') {
                // Arcane collar cape + golden broadsword
                cape = new THREE.Mesh(new THREE.BoxGeometry(0.14, ph * 0.52, torsoD * 0.92), altMat);
                cape.position.set(-torsoW * 0.54, -ph * 0.06, 0);
                bodyPivot.add(cape);
                const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.1), metalMat);
                const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.12), this.bank.toonMat(0xffcc00));
                guard.position.y = 0.14;
                const blade = makeToonMesh(new THREE.BoxGeometry(0.14, 0.95, 0.07), this.bank.toonMat(0xe5c85c, { emissive: 0xb8961f, emissiveIntensity: 0.08 }), this.bank, 0.1);
                blade.position.y = 0.62;
                weaponGroup.add(hilt, guard, blade);
                weaponGroup.position.set(0.14, -ph * 0.22, 0.08);
                weaponGroup.rotation.z = -1.28;
            } else if (cName === 'Sonic') {
                // Golden speed quills + glowing neon green daggers!
                for (let i = 0; i < 3; i++) {
                    const q = makeToonMesh(new THREE.ConeGeometry(0.14, 0.55, 5), mainMat, this.bank, 0.08);
                    q.rotation.z = Math.PI * 0.65 + i * 0.24;
                    q.position.set(-torsoW * 0.55, torsoH * (0.28 - i * 0.2), 0);
                    bodyPivot.add(q);
                }
                const dagMat = new THREE.MeshBasicMaterial({ color: 0x00ff66 });
                const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.06), dagMat);
                d1.position.set(0.28, 0, 0);
                weaponGroup.add(d1);
                const d2 = d1.clone();
                d2.position.set(0.22, -ph * 0.24, 0);
                rightArm.add(d2);
            } else if (cName === 'Gordo') {
                // Heavy shoulder pauldrons pushed cleanly to outer sides + colossal warhammer!
                [-1, 1].forEach(s => {
                    const pd = makeToonMesh(new THREE.SphereGeometry(pw * 0.21, 8, 6), altMat, this.bank, 0.08);
                    pd.position.set(-0.04, torsoH * 0.28, s * torsoD * 0.88);
                    bodyPivot.add(pd);
                });
                const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.05, 6), this.bank.toonMat(0x78716c));
                shaft.position.y = 0.32;
                const head = makeToonMesh(new THREE.BoxGeometry(0.55, 0.38, 0.42), this.bank.toonMat(0x3f3f46), this.bank, 0.08);
                head.position.y = 0.85;
                const band = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.09, 0.45), this.bank.toonMat(0xf59e0b));
                band.position.y = 0.85;
                weaponGroup.add(shaft, head, band);
                weaponGroup.rotation.z = -0.95;
            } else if (cName === 'Zoner') {
                // Ranger cloak + glowing cyan recurve laser bow
                cape = new THREE.Mesh(new THREE.BoxGeometry(0.12, ph * 0.5, torsoD * 0.88), altMat);
                cape.position.set(-torsoW * 0.5, -0.04, 0);
                bodyPivot.add(cape);
                const arc = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 6, 14, Math.PI), this.bank.toonMat(0x2899bd, { emissive: 0x0e5e7a, emissiveIntensity: 0.1 }));
                arc.rotation.z = -Math.PI * 0.5;
                arc.position.x = 0.2;
                const str = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.82, 0.03), new THREE.MeshBasicMaterial({ color: 0xe0f2fe }));
                str.position.x = 0.2;
                weaponGroup.add(arc, str);
            } else if (cName === 'Palomo') {
                // Sculpted multi-feathered swept wings angled cleanly behind the body!
                const wMat = this.bank.toonMat(0xd95f97);
                const wTipMat = this.bank.toonMat(0xf9a8d4);
                leftWing = new THREE.Group();
                rightWing = new THREE.Group();
                leftWing.position.set(-torsoW * 0.38, torsoH * 0.22, torsoD * 0.48);
                rightWing.position.set(-torsoW * 0.38, torsoH * 0.22, -torsoD * 0.48);
                const buildWingFeathers = (wingGrp, sideSign) => {
                    const specs = [
                        { l: 0.88, h: 0.24, y: 0.22, rotZ: -0.45 },
                        { l: 0.74, h: 0.19, y: 0.04, rotZ: -0.18 },
                        { l: 0.56, h: 0.16, y: -0.12, rotZ: 0.12 }
                    ];
                    specs.forEach((sp, i) => {
                        const fm = makeToonMesh(new THREE.BoxGeometry(sp.l, sp.h, 0.09), i === 0 ? wTipMat : wMat, this.bank, 0.08);
                        fm.position.set(-sp.l * 0.45, sp.y, sideSign * 0.08);
                        fm.rotation.z = sp.rotZ;
                        wingGrp.add(fm);
                    });
                };
                buildWingFeathers(leftWing, 1);
                buildWingFeathers(rightWing, -1);
                bodyPivot.add(leftWing, rightWing);
            } else if (cName === 'Blitzcrank') {
                // Industrial steam golem pipes + brass claw hook!
                const core = new THREE.Mesh(new THREE.CircleGeometry(0.18, 10), new THREE.MeshBasicMaterial({ color: 0x00ccff }));
                core.position.set(torsoW * 0.52, 0.05, 0);
                core.rotation.y = Math.PI * 0.5;
                bodyPivot.add(core);
                [-0.22, 0.22].forEach(pz => {
                    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 6), metalMat);
                    pipe.position.set(-torsoW * 0.35, torsoH * 0.55, pz);
                    bodyPivot.add(pipe);
                });
                const claw = makeToonMesh(new THREE.TorusGeometry(0.22, 0.07, 6, 10, Math.PI * 1.4), this.bank.toonMat(0xf59e0b), this.bank, 0.08);
                claw.position.set(0.32, 0, 0);
                weaponGroup.add(claw);
            } else if (cName === 'Yone') {
                // Flowing crimson scarf + steel katana
                cape = new THREE.Mesh(new THREE.BoxGeometry(0.12, ph * 0.56, torsoD * 0.85), this.bank.toonMat(0xef4444));
                cape.position.set(-torsoW * 0.52, -0.05, 0);
                bodyPivot.add(cape);
                const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.08), this.bank.toonMat(0xef4444));
                const blade = makeToonMesh(new THREE.BoxGeometry(0.08, 1.05, 0.04), this.bank.toonMat(0xd8dee6), this.bank, 0.08);
                blade.position.y = 0.62;
                weaponGroup.add(hilt, blade);
                weaponGroup.rotation.z = -0.85;
            } else if (cName === 'Bomberman') {
                // Bobbing antenna + held shiny bomb!
                antennaGroup = new THREE.Group();
                const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.32, 6), metalMat);
                stem.position.y = 0.14;
                const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), this.bank.toonMat(0xd94862));
                ball.position.y = 0.32;
                antennaGroup.add(stem, ball);
                antennaGroup.position.y = headRadius;
                headGroup.add(antennaGroup);
                const bomb = makeToonMesh(new THREE.SphereGeometry(0.19, 10, 8), darkMat, this.bank, 0.08);
                bomb.position.set(0.18, 0, 0);
                const fuse = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffcc00 }));
                fuse.position.set(0.24, 0.22, 0);
                weaponGroup.add(bomb, fuse);
            } else if (cName === 'Terranova') {
                // Rocky shoulder shards + stone gauntlet
                const rock = makeToonMesh(new THREE.DodecahedronGeometry(0.24, 0), this.bank.toonMat(0x92400e), this.bank, 0.08);
                rock.position.set(0.22, 0, 0);
                weaponGroup.add(rock);
                const sh = makeToonMesh(new THREE.OctahedronGeometry(0.18, 0), this.bank.toonMat(0xd97706), this.bank, 0.08);
                sh.position.set(-0.08, torsoH * 0.45, torsoD * 0.6);
                bodyPivot.add(sh);
            } else if (cName === 'Sett') {
                // Fiery oversized boxing gauntlets + sleek shoulder collar mane!
                const mane = makeToonMesh(new THREE.TorusGeometry(torsoW * 0.48, 0.1, 6, 12), this.bank.toonMat(0xd97706), this.bank, 0.06);
                mane.rotation.x = Math.PI * 0.5;
                mane.position.set(-0.04, torsoH * 0.4, 0);
                bodyPivot.add(mane);
                const gloveGeo = new THREE.SphereGeometry(0.2, 8, 7);
                const gloveMat = this.bank.toonMat(0xd95b1e);
                const g1 = makeToonMesh(gloveGeo, gloveMat, this.bank, 0.08); g1.position.set(0.16, -0.02, 0);
                weaponGroup.add(g1);
                const g2 = makeToonMesh(gloveGeo, gloveMat, this.bank, 0.08); g2.position.set(0.16, -ph * 0.24, 0);
                rightArm.add(g2);
            }

            // Analytical Contact Shadow placed directly on highest surface beneath fighter!
            const shadow = new THREE.Mesh(
                this.bank.geo('shadow_plane', () => new THREE.PlaneGeometry(1.15, 0.55)),
                new THREE.MeshBasicMaterial({ map: this.bank.shadowTex, transparent: true, opacity: 0.72, depthWrite: false })
            );
            shadow.rotation.x = -Math.PI * 0.5;
            shadow.userData.sharedGeo = true;
            this.entityGroup.add(shadow);

            // Shield Bubble (smooth translucent + subtle inner wireframe shell)
            const shieldGroup = new THREE.Group();
            const shieldShell = new THREE.Mesh(
                this.bank.geo('shield_geo', () => new THREE.SphereGeometry(0.95, 16, 12)),
                new THREE.MeshBasicMaterial({ color: slotHex, transparent: true, opacity: 0.28, depthWrite: false })
            );
            const shieldWire = new THREE.Mesh(
                this.bank.geo('shield_wire', () => new THREE.IcosahedronGeometry(0.97, 1)),
                new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35, depthWrite: false })
            );
            shieldShell.userData.sharedGeo = true;
            shieldWire.userData.sharedGeo = true;
            shieldGroup.add(shieldShell, shieldWire);
            shieldGroup.position.y = ph * 0.5;
            shieldGroup.visible = false;
            root.add(shieldGroup);

            // Charge aura orb / halo + fiery rotating energy ring for charging specials
            const chargeOrb = new THREE.Group();
            const chargeCore = new THREE.Mesh(
                this.bank.geo('charge_orb', () => new THREE.SphereGeometry(0.30, 12, 10)),
                new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false })
            );
            const chargeShell = new THREE.Mesh(
                this.bank.geo('charge_shell', () => new THREE.IcosahedronGeometry(0.42, 1)),
                new THREE.MeshBasicMaterial({ color: 0xff6b00, transparent: true, opacity: 0.72, depthWrite: false })
            );
            const chargeRing = new THREE.Mesh(
                this.bank.geo('charge_ring', () => new THREE.TorusGeometry(0.56, 0.045, 6, 20)),
                new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0.85, depthWrite: false })
            );
            const chargeGlow = new THREE.Sprite(
                new THREE.SpriteMaterial({
                    map: this.bank.softCircle,
                    color: 0xff6b00,
                    transparent: true,
                    opacity: 0.24,
                    depthWrite: false
                })
            );
            chargeGlow.scale.setScalar(1.18);
            chargeCore.userData.sharedGeo = true;
            chargeShell.userData.sharedGeo = true;
            chargeRing.userData.sharedGeo = true;
            chargeOrb.add(chargeGlow, chargeShell, chargeCore, chargeRing);
            chargeOrb.visible = false;
            root.add(chargeOrb);

            // Held item emblem hovering above fighter
            const heldItemMesh = new THREE.Mesh(
                this.bank.geo('held_item', () => new THREE.PlaneGeometry(0.55, 0.55)),
                new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 })
            );
            heldItemMesh.position.set(0, ph + 0.58, 0.2);
            heldItemMesh.userData.sharedGeo = true;
            heldItemMesh.visible = false;
            root.add(heldItemMesh);

            // Yone hollow soul body & glowing tether line
            let yoneBody = null, yoneTether = null;
            if (cName === 'Yone') {
                yoneBody = new THREE.Mesh(
                    new THREE.BoxGeometry(pw * 0.82, ph * 0.9, pw * 0.55),
                    new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.45 })
                );
                yoneBody.visible = false;
                this.entityGroup.add(yoneBody);
                const tGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
                yoneTether = new THREE.Line(tGeo, new THREE.LineBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 0.85 }));
                yoneTether.visible = false;
                this.entityGroup.add(yoneTether);
            }

            this.entityGroup.add(root);

            return {
                root, tiltGroup, yawGroup, bodyPivot, headGroup, headBacking, faceDisc, visor, antennaGroup,
                leftArm, rightArm, leftLeg, rightLeg, weaponGroup,
                leftWing, rightWing, cape, shadow, shieldGroup, shieldShell,
                chargeOrb, chargeCore, chargeShell, chargeRing, chargeGlow,
                heldItemMesh, yoneBody, yoneTether,
                mainMat, altMat, mainBase: mainHex, altBase: altHex, slotColor, slotHex,
                pw, ph, headTexApplied: false, headCutoutSize: 0.72, heldItemType: null,
                // Visual interpolation & diff state (works identically on Host & Guest!)
                yaw: p.facing === 1 ? -0.32 : Math.PI + 0.32,
                squashX: 1, squashY: 1,
                hitFlash: 0, spinVel: 0, spinAngle: 0,
                attackAnim: 0, dashGhostTimer: 0, lastKOTime: -10,
                prevDamage: p.damage || 0,
                prevStocks: p.stocks,
                prevGrounded: !!p.isGrounded,
                prevShieldStun: p.shieldStun || 0,
                prevJumpsUsed: p.jumpsUsed || 0,
                prevRespawning: !!p.respawning,
                prevX: p.x, prevY: p.y,
                worldHead: new THREE.Vector3()
            };
        }

        findShadowSurfaceY(p, platforms) {
            const cx = p.x + p.w * 0.5;
            const footY = p.y + p.h;
            let bestY = null;
            for (let i = 0; i < platforms.length; i++) {
                const plat = platforms[i];
                if (plat.terrainType === 'rompible' && plat.broken) continue;
                if (cx >= plat.x - 10 && cx <= plat.x + plat.w + 10 && plat.y >= footY - 8) {
                    if (bestY === null || plat.y < bestY) bestY = plat.y;
                }
            }
            return bestY;
        }

        syncFighters(game, dt) {
            const activeIds = this._activeIds;
            activeIds.clear();
            for (let i = 0; i < game.players.length; i++) activeIds.add(game.players[i].id);
            this.fighterRigs.forEach((rig, id) => {
                if (!activeIds.has(id)) {
                    this.entityGroup.remove(rig.root);
                    this.entityGroup.remove(rig.shadow);
                    safeDisposeObject(rig.shadow);
                    if (rig.yoneBody) { this.entityGroup.remove(rig.yoneBody); safeDisposeObject(rig.yoneBody); }
                    if (rig.yoneTether) { this.entityGroup.remove(rig.yoneTether); safeDisposeObject(rig.yoneTether); }
                    safeDisposeObject(rig.root);
                    this.fighterRigs.delete(id);
                }
            });

            game.players.forEach((p, idx) => {
                let rig = this.fighterRigs.get(p.id);
                if (!rig) {
                    rig = this.createFighterRig(p, idx);
                    this.fighterRigs.set(p.id, rig);
                }

                // Hide when dead or respawning
                const isDead = (game.matchType === 'stocks' && p.stocks <= 0) || p.x < -500;
                if (p.respawning || isDead) {
                    if (p.stocks < rig.prevStocks && this.elapsed - rig.lastKOTime > 0.25) {
                        rig.lastKOTime = this.elapsed;
                        this.spawnKOBeam(rig.prevX, rig.prevY, p.charData.color);
                    }
                    rig.prevStocks = p.stocks;
                    rig.prevRespawning = !!p.respawning;
                    rig.root.visible = false;
                    rig.shadow.visible = false;
                    if (rig.yoneBody) rig.yoneBody.visible = false;
                    if (rig.yoneTether) rig.yoneTether.visible = false;
                    return;
                }

                // Respawn entrance burst
                if (rig.prevRespawning && !p.respawning) {
                    this.spawnShockwave(toWX(p.x + p.w * 0.5), toWY(p.y + p.h * 0.5), 0.25, rig.slotColor, 2.2, 0.2, 0.35, false);
                    rig.squashX = 0.72; rig.squashY = 1.32;
                }

                // Detect damage hit reactively (works for both Host and Guest!)
                if (p.damage > rig.prevDamage) {
                    const diff = Math.round(p.damage - rig.prevDamage);
                    rig.hitFlash = 0.14;
                    rig.squashX = 1.36; rig.squashY = 0.68;
                    const wx = toWX(p.x + p.w * 0.5);
                    const wy = toWY(p.y + p.h * 0.5);
                    this.spawnHitStar(wx, wy, 0.65 + Math.min(0.65, diff * 0.04));
                    this.spawnShockwave(wx, wy, 0.35, diff >= 14 ? '#ff0055' : '#ffcc00', 0.25, 1.4 + diff * 0.06, 0.22, false);
                    this.spawnBurst(wx, wy, p.charData.color, Math.min(14, 5 + Math.floor(diff * 0.5)), 7.5, 0.9, 10);
                    this.addShake(clamp(diff * 0.018, 0.1, 0.42));
                    if (this.damagePopups.length >= 24) this.damagePopups.shift();
                    this.damagePopups.push({
                        wx, wy: wy + 0.8, wz: 0.5,
                        text: `+${diff}`,
                        color: diff >= 14 ? '#ff0055' : '#ffcc00',
                        life: 0.65, maxLife: 0.65,
                        scale: diff >= 14 ? 1.25 : 1.0
                    });
                }

                // Landing & Jump juice
                if (!rig.prevGrounded && p.isGrounded) {
                    rig.squashX = 1.28; rig.squashY = 0.76;
                    this.spawnShockwave(toWX(p.x + p.w * 0.5), toWY(p.y + p.h) + 0.05, 0, '#e2e8f0', 0.18, 0.85, 0.18, true);
                    this.spawnBurst(toWX(p.x + p.w * 0.5), toWY(p.y + p.h) + 0.08, '#cbd5e1', 4, 2.5, 0.55, 6);
                } else if (rig.prevGrounded && !p.isGrounded && p.vy < -2) {
                    rig.squashX = 0.82; rig.squashY = 1.24;
                    this.spawnShockwave(toWX(p.x + p.w * 0.5), toWY(p.y + p.h) + 0.05, 0, rig.slotColor, 0.18, 0.8, 0.18, true);
                } else if (p.jumpsUsed > rig.prevJumpsUsed && p.jumpsUsed >= 2) {
                    // Double-jump air ring + flip!
                    rig.spinVel = p.facing * -14;
                    this.spawnShockwave(toWX(p.x + p.w * 0.5), toWY(p.y + p.h) + 0.05, 0, '#ffffff', 0.2, 1.15, 0.24, true);
                }

                // Detect attack swings reactively
                if (p.shieldStun > rig.prevShieldStun + 4 && p.hitStun <= 0) {
                    rig.attackAnim = 0.24;
                }

                // Apply seamless auto-trimmed transparent head cutout once PNG finishes loading
                if (!rig.headTexApplied) {
                    const hInfo = this.bank.getHeadCutoutTexture(p.name);
                    if (hInfo) {
                        const targetCutoutH = Math.max(0.72, rig.ph * 0.74) / Math.max(0.5, hInfo.heightRatio);
                        rig.faceDisc.material.map = hInfo.tex;
                        rig.faceDisc.material.needsUpdate = true;
                        rig.faceDisc.scale.set(p.facing * targetCutoutH, targetCutoutH, 1);
                        rig.faceDisc.visible = true;
                        rig.headBacking.visible = false;
                        rig.visor.visible = false;
                        rig.headCutoutSize = targetCutoutH;
                        if (rig.antennaGroup) {
                            rig.antennaGroup.position.y = -rig.ph * 0.22 + targetCutoutH * hInfo.heightRatio + 0.02;
                        }
                        rig.headTexApplied = true;
                    }
                }

                // Position root at exact foot point
                const footX = toWX(p.x + p.w * 0.5);
                const footY = toWY(p.y + p.h);
                rig.root.visible = true;
                rig.root.position.set(footX, footY, 0);

                // Blinking on invulnerability
                const invulBlink = p.invulnerable > 0 && Math.floor(this.elapsed * 14) % 2 === 0;
                rig.tiltGroup.visible = !invulBlink;

                // Hit flash emissive pulse
                if (rig.hitFlash > 0) {
                    rig.hitFlash = Math.max(0, rig.hitFlash - dt);
                    const f = rig.hitFlash / 0.14;
                    rig.mainMat.emissive.setHex(0xffffff);
                    rig.mainMat.emissiveIntensity = f * 0.45;
                    rig.altMat.emissive.setHex(0xffffff);
                    rig.altMat.emissiveIntensity = f * 0.3;
                } else if (p.charData.name === 'Yone' && p.yoneSoulActive) {
                    rig.mainMat.emissive.setHex(0x8b5cf6);
                    rig.mainMat.emissiveIntensity = 0.22;
                } else {
                    rig.mainMat.emissiveIntensity = 0;
                    rig.altMat.emissiveIntensity = 0;
                }

                // Smooth 3/4 Smash yaw angle (always turns slightly toward camera so front & weapon pop!)
                const targetYaw = p.facing === 1 ? -0.32 : Math.PI + 0.32;
                rig.yaw = damp(rig.yaw, targetYaw, 18, dt);
                rig.yawGroup.rotation.y = rig.yaw;

                // Squash & stretch elastic spring back to (1,1)
                rig.squashX = damp(rig.squashX, 1, 14, dt);
                rig.squashY = damp(rig.squashY, 1, 14, dt);

                // Procedural animations
                const absVx = Math.abs(p.vx || 0);
                const isMoving = p.isGrounded && absVx > 0.25;
                const walkFreq = this.elapsed * (6 + absVx * 1.4);
                const idleBob = Math.sin(this.elapsed * 3.8 + idx) * 0.035;

                // Forward lean when running, tumble when hitstunned, glide pitch for Palomo
                let bodyTiltZ = 0;
                if (p.charData.name === 'Palomo' && p.voladorFlying && !p.isGrounded) {
                    bodyTiltZ = p.facing * -0.95;
                } else if (p.hitStun > 0) {
                    rig.spinAngle += p.facing * -14 * dt;
                    bodyTiltZ = rig.spinAngle;
                } else if (Math.abs(rig.spinVel) > 0.5) {
                    rig.spinAngle += rig.spinVel * dt;
                    rig.spinVel *= Math.pow(0.08, dt);
                    bodyTiltZ = rig.spinAngle;
                } else {
                    rig.spinAngle = damp(rig.spinAngle, 0, 14, dt);
                    bodyTiltZ = isMoving ? -p.vx * 0.035 : damp(rig.tiltGroup.rotation.z, 0, 10, dt);
                }
                rig.tiltGroup.rotation.z = bodyTiltZ;
                const heroScale = 1.18;
                rig.tiltGroup.scale.set(
                    rig.squashX * heroScale,
                    rig.squashY * heroScale,
                    (1 / Math.sqrt(Math.max(0.5, rig.squashX * rig.squashY))) * heroScale
                );

                // Articulated limb swing
                if (isMoving) {
                    const stride = Math.sin(walkFreq) * 0.85;
                    rig.leftLeg.rotation.z = stride;
                    rig.rightLeg.rotation.z = -stride;
                    rig.leftArm.rotation.z = -stride * 0.7;
                    rig.rightArm.rotation.z = stride * 0.7;
                    rig.bodyPivot.position.y = rig.ph * 0.46 + Math.abs(Math.cos(walkFreq)) * 0.07;
                    rig.headGroup.position.y = rig.ph * 0.90 + Math.abs(Math.cos(walkFreq)) * 0.06;
                } else if (!p.isGrounded) {
                    rig.leftLeg.rotation.z = 0.45;
                    rig.rightLeg.rotation.z = -0.35;
                    rig.leftArm.rotation.z = p.vy < 0 ? -0.9 : 0.7;
                    rig.rightArm.rotation.z = p.vy < 0 ? 0.8 : -0.6;
                    rig.bodyPivot.position.y = rig.ph * 0.46;
                    rig.headGroup.position.y = rig.ph * 0.90;
                } else {
                    rig.leftLeg.rotation.z = damp(rig.leftLeg.rotation.z, 0.08, 12, dt);
                    rig.rightLeg.rotation.z = damp(rig.rightLeg.rotation.z, -0.08, 12, dt);
                    rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, Math.sin(this.elapsed * 3.8 + idx) * 0.08, 10, dt);
                    rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, -Math.sin(this.elapsed * 3.8 + idx) * 0.08, 10, dt);
                    rig.bodyPivot.position.y = rig.ph * 0.46 + idleBob;
                    rig.headGroup.position.y = rig.ph * 0.90 + idleBob * 1.1;
                }

                if (rig.headTexApplied) {
                    // Orient face naturally toward fighting direction
                    rig.faceDisc.scale.x = p.facing * rig.headCutoutSize;
                    rig.faceDisc.rotation.z = isMoving ? Math.sin(walkFreq) * 0.045 : 0;
                }

                // Weapon swing override during attack
                if (rig.attackAnim > 0) {
                    rig.attackAnim = Math.max(0, rig.attackAnim - dt);
                    const t = 1 - rig.attackAnim / 0.24;
                    rig.leftArm.rotation.z = -1.6 + t * 3.1;
                }

                // Cape & wing animations
                if (rig.cape) {
                    rig.cape.rotation.z = -0.18 - Math.min(0.75, absVx * 0.09) + Math.sin(this.elapsed * 10 + idx) * 0.08;
                }
                if (rig.leftWing && rig.rightWing) {
                    const flap = Math.sin(this.elapsed * (p.isGrounded ? 4 : 20)) * (p.isGrounded ? 0.15 : 0.65);
                    rig.leftWing.rotation.y = 0.25 + flap;
                    rig.rightWing.rotation.y = -0.25 - flap;
                }

                // Afterimage ghosts on Sonic Dash, Sett Slam, Yone Return
                rig.dashGhostTimer -= dt;
                if (rig.dashGhostTimer <= 0 && (
                    (p.charData.name === 'Sonic' && p.velozDashTimer > 0) ||
                    (p.charData.name === 'Sett' && p.settIsJumping) ||
                    (p.charData.name === 'Yone' && p.yoneReturning) ||
                    (p.hitStun > 10 && (absVx > 9 || Math.abs(p.vy) > 9))
                )) {
                    const gCol = p.hitStun > 10 ? '#f8fafc' : (p.charData.name === 'Yone' ? '#c084fc' : p.charData.color);
                    this.spawnGhost(footX, footY + rig.ph * 0.5, p.w, p.h, gCol, 0.2);
                    rig.dashGhostTimer = 0.035;
                }

                // Contact Shadow anchored on highest platform underneath fighter!
                const surfY = this.findShadowSurfaceY(p, game.platforms);
                if (surfY !== null) {
                    const dist = Math.max(0, surfY - (p.y + p.h));
                    const fade = clamp(1 - dist / 320, 0, 1);
                    rig.shadow.visible = fade > 0.05;
                    rig.shadow.position.set(footX, toWY(surfY) + 0.025, 0);
                    rig.shadow.scale.set(rig.pw * (0.7 + fade * 0.65), rig.pw * (0.5 + fade * 0.4), 1);
                    rig.shadow.material.opacity = fade * 0.68;
                } else {
                    rig.shadow.visible = false;
                }

                // Shield bubble
                if (p.shieldActive) {
                    rig.shieldGroup.visible = true;
                    const sr = Math.max(0.28, p.shieldStrength / 100);
                    rig.shieldGroup.scale.setScalar(sr * (Math.max(rig.pw, rig.ph) * 0.72));
                    rig.shieldShell.material.color.setHex(sr < 0.35 ? 0xff0055 : rig.slotHex);
                    rig.shieldGroup.rotation.y += dt * 1.4;
                } else {
                    rig.shieldGroup.visible = false;
                }

                // Charge glow orb across characters
                const charge = Math.max(
                    (p.balanceadoCharge || 0) / 90,
                    (p.gordoCharge || 0) / 30,
                    (p.voladorCharge || 0) / 45,
                    (p.velozCharge || 0) / 45,
                    (p.blitzcrankCharge || 0) / 45,
                    (p.bombermanCharge || 0) / 45,
                    (p.zonerCharge || 0) / 100,
                    (p.terranovaCharge || 0) / 45,
                    (p.settCharge || 0) / 45
                );
                if (charge > 0.02) {
                    const isMagoCharge = (p.balanceadoCharge || 0) > 0;
                    const primaryCol = isMagoCharge ? 0xff6b00 : p.charData.color;
                    const rimCol = isMagoCharge ? 0xffcc00 : '#ffffff';
                    rig.chargeOrb.visible = true;
                    rig.chargeOrb.position.set(p.facing * 0.56, rig.ph * 0.62, 0.35);
                    const sc = 0.45 + charge * 1.15 + Math.sin(this.elapsed * 26) * 0.08;
                    rig.chargeOrb.scale.setScalar(sc);
                    rig.chargeShell.material.color.set(primaryCol);
                    rig.chargeGlow.material.color.set(primaryCol);
                    rig.chargeRing.material.color.set(rimCol);
                    rig.chargeShell.rotation.x += dt * 7;
                    rig.chargeShell.rotation.y += dt * 9;
                    rig.chargeRing.rotation.z += dt * (6 + charge * 10);
                    rig.chargeRing.rotation.x = Math.sin(this.elapsed * 4) * 0.65;
                    if (isMagoCharge && Math.random() < 0.35 + charge * 0.4) {
                        this.spawnParticle(
                            footX + p.facing * 0.56 + (Math.random() - 0.5) * 0.35,
                            footY + rig.ph * 0.62 + (Math.random() - 0.5) * 0.35,
                            0.35,
                            (Math.random() - 0.5) * 1.8,
                            1.5 + Math.random() * 2.2,
                            0,
                            Math.random() > 0.45 ? '#ffcc00' : '#ff4d00',
                            0.38 + charge * 0.25,
                            0.2,
                            -1.5
                        );
                    }
                } else {
                    rig.chargeOrb.visible = false;
                }

                // Held Item floating overhead
                if (p.heldItem) {
                    const iTex = this.bank.getItemTexture(p.heldItem);
                    if (iTex) {
                        rig.heldItemMesh.visible = true;
                        if (rig.heldItemType !== p.heldItem) {
                            rig.heldItemMesh.material.map = iTex;
                            rig.heldItemMesh.material.needsUpdate = true;
                            rig.heldItemType = p.heldItem;
                        }
                        rig.heldItemMesh.position.y = rig.ph + 0.58 + Math.sin(this.elapsed * 6) * 0.08;
                    }
                } else {
                    rig.heldItemMesh.visible = false;
                }

                // Yone soul body statue & glowing tether line
                if (rig.yoneBody && rig.yoneTether) {
                    if (p.yoneSoulActive) {
                        const bx = toWX(p.yoneBodyX + p.w * 0.5);
                        const by = toWY(p.yoneBodyY + p.h * 0.5);
                        rig.yoneBody.visible = true;
                        rig.yoneBody.position.set(bx, by, 0);
                        rig.yoneTether.visible = true;
                        const posAttr = rig.yoneTether.geometry.attributes.position;
                        posAttr.setXYZ(0, bx, by, 0.1);
                        posAttr.setXYZ(1, footX, footY + rig.ph * 0.5, 0.1);
                        posAttr.needsUpdate = true;
                    } else {
                        rig.yoneBody.visible = false;
                        rig.yoneTether.visible = false;
                    }
                }

                // Smooth weapon rest pose when idle (don't leave pointing straight down)
                if (rig.attackAnim <= 0 && !isMoving && p.isGrounded) {
                    rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, 0.22 + Math.sin(this.elapsed * 3.8 + idx) * 0.08, 10, dt);
                }
                // Track projected head coordinate cleanly above cutout hair, Bomberman antenna, or visor helmet
                const baseTagOffset = rig.headTexApplied ? (rig.ph * 1.48 + 0.62) : (rig.ph * 1.38 + 0.52);
                const antennaExtra = rig.antennaGroup ? 0.36 : 0;
                rig.worldHead.set(footX, footY + baseTagOffset + antennaExtra, 0);

                // Record diff snapshots
                rig.prevDamage = p.damage || 0;
                rig.prevStocks = p.stocks;
                rig.prevGrounded = !!p.isGrounded;
                rig.prevShieldStun = p.shieldStun || 0;
                rig.prevJumpsUsed = p.jumpsUsed || 0;
                rig.prevRespawning = !!p.respawning;
                rig.prevX = p.x + p.w * 0.5;
                rig.prevY = p.y + p.h * 0.5;
            });
        }

        // ---------------------------------------------------------------------
        // Projectiles, Items, Pumas, Bombers
        // ---------------------------------------------------------------------
        syncProjectiles(game, dt) {
            const active = this._activeProjs;
            active.clear();
            for (let i = 0; i < game.projectiles.length; i++) active.add(game.projectiles[i]);
            this.projMeshes.forEach((entry, prObj) => {
                if (!active.has(prObj)) {
                    this.entityGroup.remove(entry.group);
                    if (entry.chainGroup) this.entityGroup.remove(entry.chainGroup);
                    if (entry.blastRing) this.entityGroup.remove(entry.blastRing);
                    safeDisposeObject(entry.group);
                    if (entry.chainGroup) safeDisposeObject(entry.chainGroup);
                    if (entry.blastRing) safeDisposeObject(entry.blastRing);
                    this.projMeshes.delete(prObj);
                }
            });

            game.projectiles.forEach(pr => {
                let entry = this.projMeshes.get(pr);
                const expectedRadius = pr.type === 'bomberman_bomb' ? (pr.explosionRadius || 80) : null;
                if (entry && (entry.kind !== pr.type || (expectedRadius !== null && entry.radius !== expectedRadius))) {
                    this.entityGroup.remove(entry.group);
                    if (entry.chainGroup) this.entityGroup.remove(entry.chainGroup);
                    if (entry.blastRing) this.entityGroup.remove(entry.blastRing);
                    safeDisposeObject(entry.group);
                    if (entry.chainGroup) safeDisposeObject(entry.chainGroup);
                    if (entry.blastRing) safeDisposeObject(entry.blastRing);
                    this.projMeshes.delete(pr);
                    entry = null;
                }
                if (!entry) {
                    const group = new THREE.Group();
                    const r = Math.max(0.22, pr.w * S * 0.55);
                    let chainGroup = null;
                    let blastRing = null;

                    if (pr.type === 'fireball') {
                        // Blazing cel-shaded anime comet oriented along flight vector (+X forward)
                        const glow = new THREE.Sprite(
                            this.bank.spriteMat('fb_glow', this.bank.softCircle, 0xea6a1a, 0.28)
                        );
                        glow.scale.set(r * 2.9, r * 2.5, 1);

                        const core = new THREE.Mesh(
                            this.bank.geo('fb_core', () => new THREE.SphereGeometry(0.62, 12, 10)),
                            this.bank.basicMat(0xfffbeb)
                        );
                        core.userData.sharedGeo = true;
                        core.scale.set(r * 1.15, r * 0.92, r * 0.92);
                        core.position.x = r * 0.16;

                        const innerTail = new THREE.Mesh(
                            this.bank.geo('fb_tail_in', () => new THREE.ConeGeometry(0.72, 2.0, 12)),
                            this.bank.basicMat(0xffcc00, { opacity: 0.92, depthWrite: false })
                        );
                        innerTail.userData.sharedGeo = true;
                        innerTail.rotation.z = Math.PI * 0.5;
                        innerTail.scale.set(r * 0.92, r * 1.0, r * 0.92);
                        innerTail.position.x = -r * 0.56;

                        const outerTail = new THREE.Mesh(
                            this.bank.geo('fb_tail_out', () => new THREE.ConeGeometry(0.96, 2.75, 12)),
                            this.bank.basicMat(0xff4500, { opacity: 0.72, depthWrite: false })
                        );
                        outerTail.userData.sharedGeo = true;
                        outerTail.rotation.z = Math.PI * 0.5;
                        outerTail.scale.set(r * 0.95, r * 1.08, r * 0.95);
                        outerTail.position.x = -r * 0.85;

                        // Spinning fiery crown petals around core
                        const crown = new THREE.Group();
                        const petalGeo = this.bank.geo('fb_petal', () => new THREE.OctahedronGeometry(0.42, 0));
                        const petalMat = this.bank.basicMat(0xff8c00, { opacity: 0.85, depthWrite: false });
                        for (let k = 0; k < 4; k++) {
                            const pm = new THREE.Mesh(petalGeo, petalMat);
                            pm.userData.sharedGeo = true;
                            const a = (k / 4) * Math.PI * 2;
                            pm.position.set(0, Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
                            pm.scale.set(r * 1.35, r * 0.55, r * 0.55);
                            crown.add(pm);
                        }
                        const shockRing = new THREE.Mesh(
                            this.bank.geo('fb_ring', () => new THREE.TorusGeometry(0.95, 0.065, 6, 18)),
                            this.bank.basicMat(0xffdd55, { opacity: 0.72, depthWrite: false })
                        );
                        shockRing.userData.sharedGeo = true;
                        shockRing.rotation.set(0.45, 0.85, 0);
                        shockRing.position.x = r * 0.05;
                        shockRing.scale.setScalar(r);

                        group.add(glow, outerTail, innerTail, crown, core, shockRing);
                        entry = { group, kind: pr.type, crown, innerTail, outerTail, shockRing, glow, r, trailTimer: 0 };

                    } else if (pr.type === 'arrow') {
                        // Sleek laser energy bolt with crossed fletching fins & glow halo
                        const len = Math.max(0.75, pr.w * S * 1.75);
                        const halo = new THREE.Sprite(
                            this.bank.spriteMat('arr_halo', this.bank.softCircle, 0x38bdf8, 0.22)
                        );
                        halo.scale.set(len * 1.05, 0.45, 1);

                        const shaftOuter = new THREE.Mesh(
                            this.bank.geo('arr_out', () => new THREE.CylinderGeometry(0.085, 0.055, 1, 6)),
                            this.bank.basicMat(0x00ccff, { opacity: 0.85 })
                        );
                        shaftOuter.userData.sharedGeo = true;
                        shaftOuter.rotation.z = Math.PI * 0.5;
                        shaftOuter.scale.set(1, len, 1);

                        const shaftCore = new THREE.Mesh(
                            this.bank.geo('arr_in', () => new THREE.CylinderGeometry(0.032, 0.025, 1, 6)),
                            this.bank.basicMat(0xffffff)
                        );
                        shaftCore.userData.sharedGeo = true;
                        shaftCore.rotation.z = Math.PI * 0.5;
                        shaftCore.scale.set(1, len * 1.05, 1);

                        const tip = new THREE.Mesh(
                            this.bank.geo('arr_tip', () => new THREE.ConeGeometry(0.135, 0.34, 6)),
                            this.bank.basicMat(0xffffff)
                        );
                        tip.userData.sharedGeo = true;
                        tip.rotation.z = -Math.PI * 0.5;
                        tip.position.x = len * 0.56;

                        const finMat = this.bank.basicMat(0x38bdf8, { opacity: 0.9, side: THREE.DoubleSide });
                        const finGeo = this.bank.geo('arr_fin', () => new THREE.PlaneGeometry(0.28, 0.24));
                        const fin1 = new THREE.Mesh(finGeo, finMat);
                        fin1.userData.sharedGeo = true;
                        fin1.position.x = -len * 0.44;
                        fin1.rotation.z = 0.22;
                        const fin2 = fin1.clone();
                        fin2.rotation.x = Math.PI * 0.5;

                        const ring = new THREE.Mesh(
                            this.bank.geo('arr_ring', () => new THREE.TorusGeometry(0.14, 0.025, 5, 14)),
                            this.bank.basicMat(0xe0f2fe, { opacity: 0.85 })
                        );
                        ring.userData.sharedGeo = true;
                        ring.rotation.y = Math.PI * 0.5;
                        ring.position.x = len * 0.12;

                        group.add(halo, shaftOuter, shaftCore, tip, fin1, fin2, ring);
                        entry = { group, kind: pr.type, ring, r, trailTimer: 0 };

                    } else if (pr.type === 'bomb' || pr.type === 'bomberman_bomb') {
                        const isAirBomb = pr.type === 'bomb';
                        const bodyColor = isAirBomb ? 0x1e293b : 0x334155;
                        const accentColor = isAirBomb ? 0xec4899 : 0xff4500;
                        const bodyMat = isAirBomb ? this.bank.toonMat(bodyColor) : this.bank.toonMat(bodyColor, { unique: true });
                        const body = makeToonMesh(
                            this.bank.geo('bomb_body', () => new THREE.SphereGeometry(1, 12, 8)),
                            bodyMat,
                            this.bank, this.isLite ? 0 : 0.09
                        );
                        body.userData.sharedGeo = true;
                        body.scale.setScalar(r);
                        // Glowing metallic equatorial band
                        const band = new THREE.Mesh(
                            this.bank.geo('bomb_band', () => new THREE.TorusGeometry(0.96, 0.12, 5, 14)),
                            this.bank.basicMat(accentColor)
                        );
                        band.userData.sharedGeo = true;
                        band.rotation.x = Math.PI * 0.5;
                        band.scale.setScalar(r);
                        // Specular cartoon shine dot on upper-front-left
                        const shine = new THREE.Mesh(
                            this.bank.geo('bomb_shine', () => new THREE.SphereGeometry(0.2, 6, 5)),
                            this.bank.basicMat(0xffffff, { opacity: 0.72 })
                        );
                        shine.userData.sharedGeo = true;
                        shine.position.set(-r * 0.34, r * 0.38, r * 0.72);
                        shine.scale.setScalar(r);
                        // Brass fuse collar + stem (cached unit geometries to eliminate mid-fight compile/GC stalls)
                        const collar = new THREE.Mesh(
                            this.bank.geo('bomb_collar', () => new THREE.CylinderGeometry(0.32, 0.38, 0.32, 6)),
                            this.bank.toonMat(0xd9a429)
                        );
                        collar.userData.sharedGeo = true;
                        collar.position.y = r * 0.92;
                        collar.scale.setScalar(r);

                        const fuseStem = new THREE.Mesh(
                            this.bank.geo('bomb_fuse', () => {
                                const fuseCurve = new THREE.QuadraticBezierCurve3(
                                    new THREE.Vector3(0, 1.05, 0),
                                    new THREE.Vector3(0.25, 1.48, 0),
                                    new THREE.Vector3(0.52, 1.42, 0)
                                );
                                return new THREE.TubeGeometry(fuseCurve, 5, 0.09, 4, false);
                            }),
                            this.bank.toonMat(0x92400e)
                        );
                        fuseStem.userData.sharedGeo = true;
                        fuseStem.scale.setScalar(r);

                        const spark = new THREE.Sprite(
                            this.bank.spriteMat('bomb_spark', this.bank.hitStarTex, 0xffdd55, 1)
                        );
                        spark.position.set(r * 0.55, r * 1.44, 0.05);
                        spark.scale.setScalar(Math.max(0.32, r * 0.95));

                        const halo = new THREE.Sprite(
                            this.bank.spriteMat('bomb_halo', this.bank.softCircle, accentColor, 0.16)
                        );
                        halo.scale.setScalar(r * 1.8);

                        group.add(halo, body, band, shine, collar, fuseStem, spark);

                        if (isAirBomb) {
                            // Vertical tail stabilizer fins on falling aerial bombs
                            const finGeo = this.bank.geo('bomb_fin', () => new THREE.BoxGeometry(1.15, 0.52, 0.14));
                            const finMat = this.bank.toonMat(accentColor);
                            const f1 = new THREE.Mesh(finGeo, finMat);
                            f1.userData.sharedGeo = true;
                            f1.position.y = r * 0.72;
                            f1.scale.setScalar(r);
                            const f2 = new THREE.Mesh(finGeo, finMat);
                            f2.userData.sharedGeo = true;
                            f2.position.y = r * 0.72;
                            f2.rotation.y = Math.PI * 0.5;
                            f2.scale.setScalar(r);
                            group.add(f1, f2);
                        } else {
                            // Faint danger radius ring on the ground plane when Bomberman bomb lands
                            const blastR = Math.max(1.2, (pr.explosionRadius || 80) * S);
                            blastRing = new THREE.Mesh(
                                this.bank.geo('bomb_blast_ring', () => new THREE.RingGeometry(0.92, 1.0, 24)),
                                this.bank.basicMat(0xff0055, { opacity: 0.25, side: THREE.DoubleSide, depthWrite: false })
                            );
                            blastRing.userData.sharedGeo = true;
                            blastRing.scale.setScalar(blastR);
                            blastRing.rotation.x = -Math.PI * 0.5;
                            this.entityGroup.add(blastRing);
                        }

                        entry = { group, body, band, spark, halo, blastRing, kind: pr.type, r, radius: expectedRadius, trailTimer: 0 };

                    } else if (pr.type === 'hook') {
                        // Sculpted 3-prong mechanical brass-and-steel grappling claw (cached geometries!)
                        const cuff = makeToonMesh(
                            this.bank.geo('hook_cuff', () => new THREE.CylinderGeometry(0.55, 0.45, 0.9, 6)),
                            this.bank.toonMat(0x475569), this.bank, this.isLite ? 0 : 0.08
                        );
                        cuff.userData.sharedGeo = true;
                        cuff.rotation.z = Math.PI * 0.5;
                        cuff.scale.setScalar(r);
                        const core = new THREE.Mesh(
                            this.bank.geo('hook_core', () => new THREE.SphereGeometry(0.34, 6, 5)),
                            this.bank.basicMat(0x00ccff)
                        );
                        core.userData.sharedGeo = true;
                        core.position.x = r * 0.35;
                        core.scale.setScalar(r);
                        group.add(cuff, core);

                        const clawMat = this.bank.toonMat(0xf59e0b);
                        const prongGeo = this.bank.geo('hook_prong', () => new THREE.BoxGeometry(1.15, 0.28, 0.24));
                        [-1, 0, 1].forEach(idx => {
                            const prong = makeToonMesh(prongGeo, clawMat, this.bank, this.isLite ? 0 : 0.08);
                            prong.userData.sharedGeo = true;
                            const angle = idx * 0.58;
                            prong.position.set(r * 0.85, Math.sin(angle) * r * 0.45, Math.cos(angle) * r * 0.25 * (idx === 0 ? -1 : 1));
                            prong.rotation.z = angle * 0.6;
                            prong.scale.setScalar(r);
                            group.add(prong);
                        });

                        // Single InstancedMesh for all 20 steel chain links (1 draw call instead of 20!)
                        const linkGeo = this.bank.geo('hook_link', () => new THREE.TorusGeometry(0.11, 0.04, 5, 10));
                        const linkMat = this.bank.toonMat(0xe2e8f0);
                        const chainMesh = new THREE.InstancedMesh(linkGeo, linkMat, 20);
                        chainMesh.userData.sharedGeo = true;
                        chainMesh.frustumCulled = false;
                        chainGroup = chainMesh;
                        this.entityGroup.add(chainGroup);
                        entry = { group, kind: pr.type, chainGroup, chainCount: 20, r };
                    }
                    if (!entry) entry = { group, kind: pr.type, r };
                    this.entityGroup.add(group);
                    this.projMeshes.set(pr, entry);
                }

                const wx = toWX(pr.x + pr.w * 0.5);
                const wy = toWY(pr.y + pr.h * 0.5);
                const vx = Number.isFinite(pr.vx) ? pr.vx : 0;
                const vy = Number.isFinite(pr.vy) ? pr.vy : 0;
                const hasVel = (vx !== 0 || vy !== 0);
                entry.group.position.set(wx, wy, 0.14);

                if (pr.type === 'fireball') {
                    entry.group.rotation.z = hasVel ? Math.atan2(-vy, vx) : 0;
                    const flicker = 0.9 + Math.sin(this.elapsed * 38) * 0.14;
                    entry.innerTail.scale.set(entry.r * flicker, entry.r * (1.05 + Math.cos(this.elapsed * 30) * 0.22), entry.r * flicker);
                    entry.outerTail.scale.set(entry.r * flicker, entry.r * (1.1 + Math.sin(this.elapsed * 26) * 0.28), entry.r * flicker);
                    entry.crown.rotation.x += dt * 14;
                    entry.shockRing.rotation.z += dt * 9;
                    entry.shockRing.scale.setScalar(entry.r * (0.95 + Math.sin(this.elapsed * 22) * 0.12));
                    entry.glow.material.opacity = 0.24 + Math.sin(this.elapsed * 30) * 0.06;

                    entry.trailTimer -= dt;
                    if (entry.trailTimer <= 0) {
                        entry.trailTimer = this.isLite ? 0.14 : 0.022;
                        const speed = Math.hypot(vx, vy) || 10;
                        const tx = hasVel ? (-vx / speed) : -1;
                        const ty = hasVel ? (vy / speed) : 0;
                        // Hot golden ember
                        this.spawnParticle(
                            wx + tx * entry.r * 0.9 + (Math.random() - 0.5) * entry.r * 0.7,
                            wy + ty * entry.r * 0.9 + (Math.random() - 0.5) * entry.r * 0.7,
                            0.14,
                            tx * 1.8 + (Math.random() - 0.5) * 1.4,
                            ty * 1.8 + (Math.random() - 0.5) * 1.4 + 0.6,
                            (Math.random() - 0.5) * 0.6,
                            Math.random() > 0.35 ? '#ffcc00' : '#ff4d00',
                            entry.r * (0.8 + Math.random() * 0.65),
                            0.22 + Math.random() * 0.12,
                            -1.2
                        );
                        // Occasional dark rising smoke puff
                        if (!this.isLite && Math.random() < 0.4) {
                            this.spawnParticle(
                                wx + tx * entry.r * 1.4,
                                wy + ty * entry.r * 1.4,
                                0.04,
                                tx * 0.6,
                                1.2 + Math.random() * 0.6,
                                0,
                                '#334155',
                                entry.r * 0.95,
                                0.34,
                                -1.8
                            );
                        }
                    }
                } else if (pr.type === 'arrow') {
                    entry.group.rotation.z = hasVel ? Math.atan2(-vy, vx) : 0;
                    if (entry.ring) entry.ring.position.x = Math.sin(this.elapsed * 20) * 0.16;
                    entry.trailTimer -= dt;
                    if (entry.trailTimer <= 0) {
                        entry.trailTimer = this.isLite ? 0.16 : 0.03;
                        this.spawnParticle(wx, wy, 0.12, -vx * 0.05, (Math.random() - 0.5) * 0.8, 0, '#67e8f9', 0.36, 0.16, 0);
                    }
                } else if (pr.type === 'bomberman_bomb' || pr.type === 'bomb') {
                    if (pr.type === 'bomb') {
                        entry.group.rotation.z = hasVel ? (Math.atan2(-vy, vx) + Math.PI * 0.5) : 0;
                    }
                    if (entry.spark) {
                        const s = Math.max(0.32, entry.r * 0.95) * (0.8 + Math.sin(this.elapsed * 34) * 0.32);
                        entry.spark.scale.setScalar(s);
                        entry.spark.material.rotation += dt * 9;
                    }
                    if (pr.type === 'bomberman_bomb') {
                        const life = Number.isFinite(pr.life) ? pr.life : 120;
                        const urgent = life < 55;
                        const pulse = urgent ? (Math.sin(this.elapsed * 32) > 0) : (Math.sin(this.elapsed * 10) > 0.6);
                        entry.body.material.emissive.setHex(pulse ? 0xff0055 : 0x000000);
                        entry.body.material.emissiveIntensity = pulse ? (urgent ? 0.48 : 0.18) : 0;
                        entry.halo.material.opacity = urgent ? (0.2 + Math.sin(this.elapsed * 28) * 0.1) : 0.1;
                        if (entry.blastRing) {
                            entry.blastRing.position.set(wx, wy - entry.r * 0.88, 0.02);
                            entry.blastRing.material.opacity = urgent ? (0.4 + Math.sin(this.elapsed * 28) * 0.25) : 0.2;
                        }
                    }
                } else if (pr.type === 'hook' && entry.chainGroup && entry.chainCount) {
                    const owner = game.players.find(pl => pl.id === pr.attackerId);
                    if (owner) {
                        const ox = toWX(owner.x + owner.w * 0.5);
                        const oy = toWY(owner.y + owner.h * 0.5);
                        const dx = wx - ox, dy = wy - oy;
                        const len = Math.max(0.05, Math.hypot(dx, dy));
                        const rot = Math.atan2(dy, dx);
                        entry.group.rotation.z = rot;
                        entry.chainGroup.visible = len > 0.35;
                        if (entry.chainGroup.visible) {
                            const count = entry.chainCount;
                            const tmp = this._tmpObj;
                            for (let k = 0; k < count; k++) {
                                const frac = (k + 0.5) / count;
                                tmp.position.set(ox + dx * frac, oy + dy * frac, 0.08);
                                tmp.rotation.set(0, (k % 2) * (Math.PI * 0.5), rot);
                                tmp.scale.set(1.38, 0.9, 1.0);
                                tmp.updateMatrix();
                                entry.chainGroup.setMatrixAt(k, tmp.matrix);
                            }
                            entry.chainGroup.instanceMatrix.needsUpdate = true;
                        }
                    } else {
                        entry.chainGroup.visible = false;
                    }
                }
            });
        }

        syncItemsAndEvents(game) {
            // Collectibles
            const activeItems = this._activeItems;
            activeItems.clear();
            for (let i = 0; i < game.items.length; i++) activeItems.add(game.items[i]);
            this.itemMeshes.forEach((entry, obj) => {
                if (!activeItems.has(obj)) {
                    this.entityGroup.remove(entry.group);
                    safeDisposeObject(entry.group);
                    this.itemMeshes.delete(obj);
                }
            });
            game.items.forEach(item => {
                let entry = this.itemMeshes.get(item);
                if (!entry) {
                    const group = new THREE.Group();
                    const ring = new THREE.Mesh(
                        new THREE.TorusGeometry(0.45, 0.055, 6, 20),
                        new THREE.MeshBasicMaterial({ color: 0xffcc00 })
                    );
                    const disc = new THREE.Mesh(
                        new THREE.PlaneGeometry(0.65, 0.65),
                        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })
                    );
                    const beam = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.28, 0.04, 14, 8, 1, true),
                        new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
                    );
                    beam.position.y = 7;
                    group.add(ring, disc, beam);
                    this.entityGroup.add(group);
                    entry = { group, ring, disc, beam, texApplied: false, kind: item.type };
                    this.itemMeshes.set(item, entry);
                }
                if (entry.kind !== item.type) {
                    entry.kind = item.type;
                    entry.texApplied = false;
                }
                if (!entry.texApplied) {
                    const tex = this.bank.getItemTexture(item.type);
                    if (tex) {
                        entry.disc.material.map = tex;
                        entry.disc.material.needsUpdate = true;
                        entry.texApplied = true;
                    }
                }
                entry.group.position.set(toWX(item.x + item.w * 0.5), toWY(item.y + item.h * 0.5) + Math.sin(this.elapsed * 5) * 0.08, 0.2);
                entry.ring.rotation.y = this.elapsed * 2.5;
                entry.beam.visible = !item.isGrounded;
            });

            // Pumas (huge rushing golden shockwave charge!)
            const activePumas = this._activePumas;
            activePumas.clear();
            for (let i = 0; i < game.pumas.length; i++) activePumas.add(game.pumas[i]);
            this.pumaMeshes.forEach((group, obj) => {
                if (!activePumas.has(obj)) {
                    this.entityGroup.remove(group);
                    safeDisposeObject(group);
                    this.pumaMeshes.delete(obj);
                }
            });
            game.pumas.forEach(puma => {
                let group = this.pumaMeshes.get(puma);
                if (!group) {
                    group = new THREE.Group();
                    const tex = this.bank.getItemTexture('puma');
                    const card = new THREE.Mesh(
                        new THREE.PlaneGeometry(puma.w * S, puma.h * S),
                        new THREE.MeshBasicMaterial({ map: tex || null, color: tex ? 0xffffff : 0xb45309, transparent: true })
                    );
                    const cone = new THREE.Mesh(
                        new THREE.ConeGeometry(puma.h * S * 0.72, 2.2, 12, 1, true),
                        new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
                    );
                    cone.rotation.z = Math.PI * 0.5;
                    cone.position.x = 0.6;
                    group.add(card, cone);
                    this.entityGroup.add(group);
                    this.pumaMeshes.set(puma, group);
                }
                const wx = toWX(puma.x + puma.w * 0.5);
                const wy = toWY(puma.y + puma.h * 0.5);
                group.position.set(wx, wy, 0.35);
                if (Math.random() < (this.isLite ? 0.12 : 0.5)) this.spawnParticle(wx - 1.0, wy + (Math.random() - 0.5), 0.1, -3, 1.5, 0, '#ffcc00', 0.85, 0.25, 4);
            });

            // Bombers (flying jet strike!)
            const activeBombers = this._activeBombers;
            activeBombers.clear();
            for (let i = 0; i < game.bombers.length; i++) activeBombers.add(game.bombers[i]);
            this.bomberMeshes.forEach((group, obj) => {
                if (!activeBombers.has(obj)) {
                    this.entityGroup.remove(group);
                    safeDisposeObject(group);
                    this.bomberMeshes.delete(obj);
                }
            });
            game.bombers.forEach(b => {
                let group = this.bomberMeshes.get(b);
                if (!group) {
                    group = new THREE.Group();
                    const tex = this.bank.getItemTexture('yahu-strike');
                    const card = new THREE.Mesh(
                        new THREE.PlaneGeometry(b.w * S, b.h * S),
                        new THREE.MeshBasicMaterial({ map: tex || null, color: tex ? 0xffffff : 0x64748b, transparent: true })
                    );
                    const wing = makeToonMesh(new THREE.BoxGeometry(b.w * S * 0.9, 0.14, 2.2), this.bank.toonMat(0x475569), this.bank, 0.04);
                    wing.position.set(0, -0.1, -0.4);
                    group.add(wing, card);
                    this.entityGroup.add(group);
                    this.bomberMeshes.set(b, group);
                }
                const wx = toWX(b.x + b.w * 0.5);
                const wy = toWY(b.y + b.h * 0.5);
                group.position.set(wx, wy, 0.25);
                if (Math.random() < (this.isLite ? 0.12 : 0.5)) this.spawnParticle(wx + 1.8, wy, 0.1, 2.5, (Math.random() - 0.5) * 0.6, 0, '#e2e8f0', 0.9, 0.4, 0);
            });
        }

        // Pull lightweight ambient particles emitted from game.js / multiplayer.js (per-particle flag avoids missed spawns when older ones expire!)
        syncEngineParticles(game) {
            const arr = game.particles;
            if (!arr || arr.length === 0) return;
            for (let i = 0; i < arr.length; i++) {
                const pt = arr[i];
                if (!pt || pt._vfx25d) continue;
                pt._vfx25d = true;
                if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
                this.spawnParticle(
                    toWX(pt.x), toWY(pt.y), (Math.random() - 0.5) * 0.4,
                    (pt.vx || 0) * 0.65, -(pt.vy || 0) * 0.65, (Math.random() - 0.5) * 2.5,
                    pt.color || '#ffffff',
                    Math.max(0.45, (pt.radius || 4) * 0.16),
                    clamp((pt.life || 30) / 60, 0.18, 0.7),
                    9
                );
            }
        }

        // ---------------------------------------------------------------------
        // Update Camera, Background Animations & Pooled VFX
        // ---------------------------------------------------------------------
        updateWorldAndVFX(game, dt) {
            this.elapsed += dt;

            // Animate background props
            const animMul = this.reducedMotion ? 0.15 : 1.0;
            for (let i = 0; i < this.animatedProps.length; i++) {
                const ap = this.animatedProps[i];
                if (ap.kind === 'cloud') {
                    ap.obj.position.x -= ap.speed * dt * animMul;
                    if (ap.obj.position.x < -ap.range * 0.6) ap.obj.position.x = ap.range * 0.6;
                } else if (ap.kind === 'float') {
                    ap.obj.position.y = ap.baseY + Math.sin(this.elapsed * ap.freq + ap.phase) * ap.amp * animMul;
                } else if (ap.kind === 'bob') {
                    ap.obj.position.y = ap.baseY + Math.sin(this.elapsed * ap.freq) * ap.amp * animMul;
                } else if (ap.kind === 'spinZ') {
                    ap.obj.rotation.z += ap.speed * dt * animMul;
                } else if (ap.kind === 'swayZ') {
                    ap.obj.rotation.z = Math.sin(this.elapsed * ap.freq + ap.phase) * ap.amp * animMul;
                } else if (ap.kind === 'flicker') {
                    const s = 0.85 + Math.sin(this.elapsed * 22 + ap.phase) * 0.18 + Math.cos(this.elapsed * 13) * 0.1;
                    ap.obj.scale.set(s, s * 1.25, s);
                }
            }

            if (this.ambientPoints && !this.reducedMotion && !this.isLite) {
                const attr = this.ambientPoints.geometry.attributes.position;
                for (let i = 0; i < attr.count; i++) {
                    let y = attr.getY(i) + this.ambientVel[i] * dt;
                    if (y > 8) y = -7.5;
                    attr.setY(i, y);
                }
                attr.needsUpdate = true;
            }

            // Update pooled 3D particles
            for (let i = 0; i < this.particlePool.length; i++) {
                const p = this.particlePool[i];
                if (!p.active) continue;
                p.life -= dt;
                if (p.life <= 0) { p.active = false; p.mesh.visible = false; continue; }
                p.vy -= p.gravity * dt;
                p.mesh.position.x += p.vx * dt;
                p.mesh.position.y += p.vy * dt;
                p.mesh.position.z += p.vz * dt;
                p.mesh.rotation.x += p.rx * dt;
                p.mesh.rotation.y += p.ry * dt;
                const t = p.life / p.maxLife;
                p.mat.opacity = t;
                p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * (0.4 + t * 0.8)));
            }

            // Shockwaves
            for (let i = 0; i < this.shockwavePool.length; i++) {
                const sw = this.shockwavePool[i];
                if (!sw.active) continue;
                sw.life -= dt;
                if (sw.life <= 0) { sw.active = false; sw.mesh.visible = false; continue; }
                const t = 1 - sw.life / sw.maxLife;
                const eased = 1 - Math.pow(1 - t, 3);
                sw.mesh.scale.setScalar(lerp(sw.startR, sw.endR, eased));
                sw.mat.opacity = (1 - t) * 0.52;
            }

            // Slashes
            for (let i = 0; i < this.slashPool.length; i++) {
                const sl = this.slashPool[i];
                if (!sl.active) continue;
                sl.life -= dt;
                if (sl.life <= 0) { sl.active = false; sl.mesh.visible = false; continue; }
                const t = sl.life / sl.maxLife;
                sl.mesh.rotation.z += sl.rotSpeed * dt;
                sl.mat.opacity = t * 0.72;
            }

            // Ghosts
            for (let i = 0; i < this.ghostPool.length; i++) {
                const gh = this.ghostPool[i];
                if (!gh.active) continue;
                gh.life -= dt;
                if (gh.life <= 0) { gh.active = false; gh.mesh.visible = false; continue; }
                gh.mat.opacity = (gh.life / gh.maxLife) * 0.45;
            }

            // KO Beams
            for (let i = 0; i < this.koBeamPool.length; i++) {
                const b = this.koBeamPool[i];
                if (!b.active) continue;
                b.life -= dt;
                if (b.life <= 0) { b.active = false; b.mesh.visible = false; continue; }
                const t = b.life / b.maxLife;
                b.mat.opacity = t * 0.42;
                b.mesh.scale.x = 0.38 + t * 0.62;
                b.mesh.scale.z = 0.38 + t * 0.62;
            }

            // Hit Stars
            for (let i = 0; i < this.hitStarPool.length; i++) {
                const hs = this.hitStarPool[i];
                if (!hs.active) continue;
                hs.life -= dt;
                if (hs.life <= 0) { hs.active = false; hs.mesh.visible = false; continue; }
                const t = 1 - hs.life / hs.maxLife;
                hs.mesh.scale.setScalar(hs.baseScale * (0.7 + t * 0.9));
                hs.mat.opacity = 1 - t * t;
            }

            // Damage popups
            for (let i = this.damagePopups.length - 1; i >= 0; i--) {
                const dp = this.damagePopups[i];
                dp.life -= dt;
                dp.wy += 2.2 * dt;
                if (dp.life <= 0) this.damagePopups.splice(i, 1);
            }

            // Screen shake & flash decay
            if (this.shakeMag > 0.005) {
                this.shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
                this.shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
                this.shakeMag *= Math.pow(0.002, dt);
            } else {
                this.shakeMag = 0;
                this.shakeX = 0;
                this.shakeY = 0;
            }
            if (this.screenFlash > 0) this.screenFlash = Math.max(0, this.screenFlash - dt * 1.8);

            // Dynamic Super Smash Bros 2.5D Camera!
            this.updateCamera(game, dt);
        }

        updateCamera(game, dt) {
            const aspect = Math.max(0.8, this.camera.aspect);
            const aspectCompensation = aspect < 1.55 ? (1.55 / aspect) : 1.0;

            if (game.slowMoActive && game.slowMoTarget) {
                const t = game.slowMoTarget;
                const tx = clamp(toWX(t.x + t.w * 0.5), -10, 10);
                const ty = clamp(toWY(t.y + t.h * 0.5), -5.5, 5.5);
                this.camLook.x = damp(this.camLook.x, tx, 8, dt);
                this.camLook.y = damp(this.camLook.y, ty, 8, dt);
                this.camPos.x = damp(this.camPos.x, tx * 0.9, 6, dt);
                this.camPos.y = damp(this.camPos.y, ty + 0.9, 6, dt);
                this.camPos.z = damp(this.camPos.z, 12.2 * aspectCompensation, 6, dt);
                this.camRoll = damp(this.camRoll, this.reducedMotion ? 0 : (tx > 0 ? -0.045 : 0.045), 6, dt);
            } else {
                let targetX = 0, targetY = -0.35, targetZ = 22.8;
                let activeCount = 0;
                let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
                for (let i = 0; i < game.players.length; i++) {
                    const p = game.players[i];
                    if (p.respawning || (game.matchType === 'stocks' && p.stocks <= 0) || p.x <= -500) continue;
                    activeCount++;
                    const wx = toWX(p.x + p.w * 0.5);
                    const wy = toWY(p.y + p.h * 0.5);
                    if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
                    if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
                }
                if (activeCount > 0) {
                    const midX = (minX + maxX) * 0.5;
                    const midY = (minY + maxY) * 0.5;
                    // Blend focus gently toward center so stage stays heroically framed
                    targetX = clamp(midX * 0.34, -4.2, 4.2);
                    targetY = clamp(midY * 0.36 - 0.1, -2.0, 2.0);

                    const spreadX = (maxX - minX) + 12.0;
                    const spreadY = (maxY - minY) + 8.5;
                    const neededZ = Math.max(spreadX / (aspect * 0.72), spreadY / 0.68);
                    targetZ = clamp(neededZ, 20.5, 28.0);
                }
                targetZ *= aspectCompensation;
                const subtleSway = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.65) * 0.18;

                this.camLook.x = damp(this.camLook.x, targetX, 4.2, dt);
                this.camLook.y = damp(this.camLook.y, targetY - 0.2, 4.2, dt);
                this.camPos.x = damp(this.camPos.x, targetX * 1.15 + subtleSway, 3.8, dt);
                this.camPos.y = damp(this.camPos.y, targetY + 1.85 + (targetZ - 17) * 0.11, 3.8, dt);
                this.camPos.z = damp(this.camPos.z, targetZ, 3.2, dt);
                this.camRoll = damp(this.camRoll, 0, 6, dt);
            }

            this.camera.position.set(this.camPos.x + this.shakeX, this.camPos.y + this.shakeY, this.camPos.z);
            this.camera.up.set(Math.sin(this.camRoll), Math.cos(this.camRoll), 0);
            this.camera.lookAt(this.camLook.x + this.shakeX * 0.35, this.camLook.y + this.shakeY * 0.35, 0);
        }

        // ---------------------------------------------------------------------
        // Projected 2D Overlay (micro bars, P1..P4 badges, Yone marks, KO speedlines)
        // Zero shadowBlur for max frame rate!
        // ---------------------------------------------------------------------
        renderOverlay(game, ctx) {
            const w = this.overlayCanvas.width;
            const h = this.overlayCanvas.height;
            ctx.clearRect(0, 0, w, h);

            // Brief KO screen flash
            if (this.screenFlash > 0.01 && !this.reducedMotion) {
                ctx.save();
                ctx.globalAlpha = this.screenFlash;
                ctx.fillStyle = this.screenFlashColor;
                ctx.fillRect(0, 0, w, h);
                ctx.restore();
            }

            // Dramatic anime speedlines on slow-mo KO zoom!
            if (game.slowMoActive && !this.reducedMotion) {
                ctx.save();
                ctx.translate(w * 0.5, h * 0.5);
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
                ctx.lineWidth = 2.5;
                const outer = Math.hypot(w, h) * 0.55;
                for (let i = 0; i < 24; i++) {
                    const a = (i / 24) * Math.PI * 2 + this.elapsed * 0.8;
                    const inner = Math.min(w, h) * (0.28 + ((i * 37) % 10) * 0.015);
                    ctx.beginPath();
                    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
                    ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
                    ctx.stroke();
                }
                ctx.restore();
            }

            // Project each fighter's head tag, cooldown bar, Yone mark & off-screen bubble
            game.players.forEach((p, idx) => {
                if (p.respawning || (game.matchType === 'stocks' && p.stocks <= 0) || p.x < -500) return;
                const rig = this.fighterRigs.get(p.id);
                if (!rig) return;

                const pt = this._projVec.copy(rig.worldHead).project(this.camera);
                const sx = (pt.x * 0.5 + 0.5) * w;
                const sy = (-pt.y * 0.5 + 0.5) * h;
                const color = PLAYER_COLORS[idx % PLAYER_COLORS.length];

                // Offscreen Smash bubble indicator!
                if (sx < 18 || sx > w - 18 || sy < 18 || sy > h - 18) {
                    const bx = clamp(sx, 36, w - 36);
                    const by = clamp(sy, 36, h - 36);
                    ctx.save();
                    ctx.fillStyle = 'rgba(26, 15, 31, 0.82)';
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.arc(bx, by, 22, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                    ctx.fillStyle = '#ffffff';
                    ctx.font = '700 13px "Russo One", sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(`P${idx + 1}`, bx, by);
                    ctx.restore();
                    return;
                }

                // Player chevron triangle
                ctx.save();
                ctx.fillStyle = color;
                ctx.strokeStyle = '#120b18';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(sx, sy - 6);
                ctx.lineTo(sx - 6, sy - 16);
                ctx.lineTo(sx + 6, sy - 16);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();

                // Tiny P1/P2 tag
                ctx.font = '700 11px "Russo One", sans-serif';
                ctx.textAlign = 'center';
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#120b18';
                ctx.strokeText(`P${idx + 1}`, sx, sy - 20);
                ctx.fillStyle = '#ffffff';
                ctx.fillText(`P${idx + 1}`, sx, sy - 20);

                // Special cooldown micro-bar
                if (typeof getPlayerCooldownProgress === 'function') {
                    const cd = getPlayerCooldownProgress(p);
                    const fillRatio = cd.max > 0 ? clamp((cd.max - cd.current) / cd.max, 0, 1) : 1;
                    const isReady = cd.current <= 0;
                    const bw = 30, bh = 4;
                    ctx.fillStyle = 'rgba(18, 11, 24, 0.72)';
                    ctx.fillRect(sx - bw * 0.5 - 1, sy - 2, bw + 2, bh + 2);
                    ctx.fillStyle = isReady ? '#ffffff' : 'rgba(226, 232, 240, 0.65)';
                    ctx.fillRect(sx - bw * 0.5, sy - 1, bw * fillRatio, bh);
                    if (isReady) {
                        ctx.strokeStyle = color;
                        ctx.lineWidth = 1.2;
                        ctx.strokeRect(sx - bw * 0.5 - 1, sy - 2, bw + 2, bh + 2);
                    }
                }

                // Yone's mark
                if (p.yoneMarkedBy) {
                    const markerYone = game.players.find(pl => pl.id === p.yoneMarkedBy);
                    const isReturning = markerYone ? markerYone.yoneReturning : false;
                    ctx.translate(sx, sy - 38);
                    if (isReturning) {
                        ctx.strokeStyle = '#ff0055';
                        ctx.lineWidth = 3.5;
                        ctx.beginPath();
                        ctx.moveTo(-8, -8); ctx.lineTo(8, 8);
                        ctx.moveTo(8, -8); ctx.lineTo(-8, 8);
                        ctx.stroke();
                    } else {
                        ctx.fillStyle = '#c084fc';
                        ctx.strokeStyle = '#120b18';
                        ctx.lineWidth = 2;
                        ctx.beginPath();
                        ctx.moveTo(0, -8); ctx.lineTo(6, 0); ctx.lineTo(0, 8); ctx.lineTo(-6, 0);
                        ctx.closePath();
                        ctx.fill();
                        ctx.stroke();
                    }
                }
                ctx.restore();
            });

            // Floating damage popups
            this.damagePopups.forEach(dp => {
                const pt = this._projVec.set(dp.wx, dp.wy, dp.wz).project(this.camera);
                const sx = (pt.x * 0.5 + 0.5) * w;
                const sy = (-pt.y * 0.5 + 0.5) * h;
                const alpha = clamp(dp.life / dp.maxLife, 0, 1);
                ctx.save();
                ctx.globalAlpha = alpha;
                ctx.font = `700 ${Math.round(18 * dp.scale)}px "Russo One", sans-serif`;
                ctx.textAlign = 'center';
                ctx.lineWidth = 4;
                ctx.strokeStyle = '#120b18';
                ctx.strokeText(dp.text, sx, sy);
                ctx.fillStyle = dp.color;
                ctx.fillText(dp.text, sx, sy);
                ctx.restore();
            });
        }

        // ---------------------------------------------------------------------
        // Main Per-Frame Render Entry
        // ---------------------------------------------------------------------
        render(game, overlayCtx) {
            if (!this.enabled) return;
            const now = performance.now();
            const dt = clamp((now - this.lastRenderTime) / 1000, 0.001, 0.05);
            this.lastRenderTime = now;

            if (this.canvas3d.width === 0 || this.canvas3d.height === 0) {
                this.resize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));
            }

            if (typeof activeStage !== 'undefined' && activeStage !== this.stageKey) {
                this.buildStageEnvironment(activeStage);
            }

            this.syncPlatforms(game.platforms);
            this.syncFighters(game, dt);
            this.syncProjectiles(game, dt);
            this.syncItemsAndEvents(game);
            this.syncEngineParticles(game);
            this.updateWorldAndVFX(game, dt);

            this.renderer.render(this.scene, this.camera);
            this.renderOverlay(game, overlayCtx || this.overlayCtx);
        }
    }

    window.SmashRenderer25D = SmashRenderer25D;
})();
