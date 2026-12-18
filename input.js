// Control Keys Configuration
let controls = {
    p1: {
        left: 'KeyA',
        right: 'KeyD',
        up: 'KeyW',
        down: 'KeyS',
        jump: 'KeyW',
        attackA: 'KeyJ',
        attackB: 'KeyK',
        shield: 'KeyL',
        grab: 'KeyU'
    },
    p2: {
        left: 'ArrowLeft',
        right: 'ArrowRight',
        up: 'ArrowUp',
        down: 'ArrowDown',
        jump: 'ArrowUp',
        attackA: 'Numpad1',
        attackB: 'Numpad2',
        shield: 'Numpad3',
        grab: 'Numpad0'
    },
    p3: {
        left: 'KeyF',
        right: 'KeyH',
        up: 'KeyT',
        down: 'KeyG',
        jump: 'KeyT',
        attackA: 'KeyY',
        attackB: 'KeyU',
        shield: 'KeyI',
        grab: 'KeyO'
    },
    p4: {
        left: 'Numpad4',
        right: 'Numpad6',
        up: 'Numpad8',
        down: 'Numpad5',
        jump: 'Numpad8',
        attackA: 'Numpad7',
        attackB: 'Numpad9',
        shield: 'NumpadDivide',
        grab: 'NumpadMultiply'
    }
};

// Fallback keyboard alternative keys if Numpad doesn't exist
const alternateP2Controls = {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    up: 'ArrowUp',
    down: 'ArrowDown',
    jump: 'ArrowUp',
    attackA: 'KeyZ',
    attackB: 'KeyX',
    shield: 'KeyC',
    grab: 'KeyV'
};

// Gamepad bindings: index = player slot (0-3), value = gamepad index or null
// gamepadBindings[0] = null means P1 uses no gamepad (keyboard only)
// gamepadBindings[0] = 0 means P1 uses gamepad at index 0
let gamepadBindings = [null, null, null, null];

// Gamepad button mapping for DualShock / standard gamepad
// Based on the W3C Gamepad API standard layout
const GAMEPAD_BUTTON_MAP = {
    jump: 0,       // Cross (×) / A
    attackA: 2,    // Square (□) / X
    attackB: 3,    // Triangle (△) / Y
    shield: 6,     // L2 / LT (analog trigger)
    grab: 5,       // R1 / RB
    // Extra alternatives
    shieldAlt: 4,  // L1 / LB
    start: 9,      // Options / Start
    select: 8,     // Share / Back
};

// Axis thresholds
const AXIS_THRESHOLD = 0.35;

// Load settings if stored
try {
    const saved = localStorage.getItem('smashturbanda_settings');
    if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.controls) {
            // Merge saved controls, preserving defaults for missing keys
            controls.p1 = { ...controls.p1, ...(parsed.controls.p1 || {}) };
            controls.p2 = { ...controls.p2, ...(parsed.controls.p2 || {}) };
            controls.p3 = { ...controls.p3, ...(parsed.controls.p3 || {}) };
            controls.p4 = { ...controls.p4, ...(parsed.controls.p4 || {}) };
        }
        if (parsed.gamepadBindings) {
            gamepadBindings = parsed.gamepadBindings;
        }
        
        if (parsed.masterVolume !== undefined) {
            masterVolume = parsed.masterVolume;
        } else if (parsed.volume !== undefined) {
            masterVolume = parsed.volume;
        }
        
        if (parsed.musicVolume !== undefined) {
            musicVolume = parsed.musicVolume;
        }
        
        if (parsed.sfxVolume !== undefined) {
            sfxVolume = parsed.sfxVolume;
        }
    }
} catch (e) {
    console.warn("Could not load controls settings", e);
}

// Active keys state
const keysPressed = {};

window.addEventListener('keydown', (e) => {
    keysPressed[e.code] = true;
    initAudio(); // Initialize on user interaction
});

window.addEventListener('keyup', (e) => {
    keysPressed[e.code] = false;
});

// =============================================
// Gamepad API System
// =============================================

// Cache of previous gamepad button states (for edge detection)
const gamepadPrevStates = {}; // keyed by gamepad index

/**
 * Get connected gamepads from the browser.
 * Returns an array where index = gamepad slot, value = Gamepad or null.
 */
function getConnectedGamepads() {
    if (!navigator.getGamepads) return [];
    return navigator.getGamepads();
}

/**
 * Read the digital state of a gamepad given its index.
 * Returns an object: { left, right, up, down, jump, attackA, attackB, shield, grab, anyButton }
 */
function readGamepadState(gamepadIndex) {
    const gamepads = getConnectedGamepads();
    const gp = gamepads[gamepadIndex];
    if (!gp || !gp.connected) return null;

    const b = gp.buttons;
    const axes = gp.axes;

    // D-Pad (buttons 12-15 on standard layout)
    const dpadUp    = b[12] && b[12].pressed;
    const dpadDown  = b[13] && b[13].pressed;
    const dpadLeft  = b[14] && b[14].pressed;
    const dpadRight = b[15] && b[15].pressed;

    // Analog sticks (axes 0=LX, 1=LY)
    const stickLeft  = axes[0] !== undefined && axes[0] < -AXIS_THRESHOLD;
    const stickRight = axes[0] !== undefined && axes[0] > AXIS_THRESHOLD;
    const stickUp    = axes[1] !== undefined && axes[1] < -AXIS_THRESHOLD;
    const stickDown  = axes[1] !== undefined && axes[1] > AXIS_THRESHOLD;

    const left   = stickLeft  || dpadLeft;
    const right  = stickRight || dpadRight;
    const up     = stickUp    || dpadUp;
    const down   = stickDown  || dpadDown;

    const jump    = (b[GAMEPAD_BUTTON_MAP.jump]    && b[GAMEPAD_BUTTON_MAP.jump].pressed)    || up;
    const attackA = (b[GAMEPAD_BUTTON_MAP.attackA] && b[GAMEPAD_BUTTON_MAP.attackA].pressed);
    const attackB = (b[GAMEPAD_BUTTON_MAP.attackB] && b[GAMEPAD_BUTTON_MAP.attackB].pressed);
    const shield  = (b[GAMEPAD_BUTTON_MAP.shield]  && b[GAMEPAD_BUTTON_MAP.shield].value > 0.1) ||
                    (b[GAMEPAD_BUTTON_MAP.shieldAlt] && b[GAMEPAD_BUTTON_MAP.shieldAlt].pressed);
    const grab    = (b[GAMEPAD_BUTTON_MAP.grab]    && b[GAMEPAD_BUTTON_MAP.grab].pressed);

    // anyButton: any face button or direction pressed (for CSS selection detection)
    let anyButton = left || right || up || down;
    for (let i = 0; i < Math.min(b.length, 16); i++) {
        if (b[i] && b[i].pressed) { anyButton = true; break; }
    }

    return { left, right, up, down, jump, attackA, attackB, shield, grab, anyButton };
}

// Mobile Touch Input State
const mobileInputState = {
    left: false,
    right: false,
    up: false,
    down: false,
    jump: false,
    attackA: false,
    attackB: false,
    shield: false,
    grab: false,
};

/**
 * Get combined input state for a player slot (0-indexed).
 * Merges keyboard state, gamepad state, and mobile touch state (for P1) with OR logic.
 * playerSlot: 0=P1, 1=P2, 2=P3, 3=P4
 */
function getPlayerInputState(playerSlot) {
    const pKey = `p${playerSlot + 1}`; // 'p1', 'p2', 'p3', 'p4'
    const layout = controls[pKey] || controls.p1;

    // Keyboard state
    const kb = {
        left:    keysPressed[layout.left]    || false,
        right:   keysPressed[layout.right]   || false,
        up:      keysPressed[layout.up]      || false,
        down:    keysPressed[layout.down]    || false,
        jump:    keysPressed[layout.jump]    || false,
        attackA: keysPressed[layout.attackA] || false,
        attackB: keysPressed[layout.attackB] || false,
        shield:  keysPressed[layout.shield]  || false,
        grab:    keysPressed[layout.grab]    || false,
    };

    // Mobile Touch State (only for P1 / Local user)
    const mobile = (playerSlot === 0) ? mobileInputState : {
        left: false, right: false, up: false, down: false, jump: false, attackA: false, attackB: false, shield: false, grab: false
    };

    // Gamepad state
    const gpIndex = gamepadBindings[playerSlot];
    if (gpIndex !== null && gpIndex !== undefined) {
        const gp = readGamepadState(gpIndex);
        if (gp) {
            return {
                left:    kb.left    || gp.left    || mobile.left,
                right:   kb.right   || gp.right   || mobile.right,
                up:      kb.up      || gp.up      || mobile.up,
                down:    kb.down    || gp.down    || mobile.down,
                jump:    kb.jump    || gp.jump    || mobile.jump,
                attackA: kb.attackA || gp.attackA || mobile.attackA,
                attackB: kb.attackB || gp.attackB || mobile.attackB,
                shield:  kb.shield  || gp.shield  || mobile.shield,
                grab:    kb.grab    || gp.grab    || mobile.grab,
            };
        }
    }

    // If no gamepad, return keyboard OR mobile
    return {
        left:    kb.left    || mobile.left,
        right:   kb.right   || mobile.right,
        up:      kb.up      || mobile.up,
        down:    kb.down    || mobile.down,
        jump:    kb.jump    || mobile.jump,
        attackA: kb.attackA || mobile.attackA,
        attackB: kb.attackB || mobile.attackB,
        shield:  kb.shield  || mobile.shield,
        grab:    kb.grab    || mobile.grab,
    };
}

/**
 * Detect which player slot (0-3) is pressing any button on a gamepad.
 * Returns the player slot index, or -1 if none.
 * Used to auto-detect who is selecting in the CSS.
 */
function detectActiveGamepadPlayer() {
    const gamepads = getConnectedGamepads();
    for (let gpIdx = 0; gpIdx < gamepads.length; gpIdx++) {
        const gp = gamepads[gpIdx];
        if (!gp || !gp.connected) continue;

        // Find which player slot is bound to this gamepad
        const playerSlot = gamepadBindings.indexOf(gpIdx);
        if (playerSlot === -1) continue;

        const state = readGamepadState(gpIdx);
        if (state && state.anyButton) {
            // Check it's a new press (edge detection)
            const prev = gamepadPrevStates[gpIdx];
            if (!prev || !prev.anyButton) {
                return playerSlot;
            }
        }
    }
    return -1;
}

/**
 * Update previous gamepad states. Call once per frame or at detection time.
 */
function updateGamepadPrevStates() {
    const gamepads = getConnectedGamepads();
    for (let gpIdx = 0; gpIdx < gamepads.length; gpIdx++) {
        const gp = gamepads[gpIdx];
        if (!gp || !gp.connected) continue;
        const state = readGamepadState(gpIdx);
        gamepadPrevStates[gpIdx] = state;
    }
}

// Listen for gamepad connect/disconnect events
window.addEventListener('gamepadconnected', (e) => {
    console.log(`[Gamepad] Connected: ${e.gamepad.id} at index ${e.gamepad.index}`);
    // Notify the UI if it's ready
    if (typeof onGamepadConnected === 'function') {
        onGamepadConnected(e.gamepad);
    }
});

window.addEventListener('gamepaddisconnected', (e) => {
    console.log(`[Gamepad] Disconnected: ${e.gamepad.id} at index ${e.gamepad.index}`);
    // Clear any binding that pointed to this gamepad
    for (let i = 0; i < gamepadBindings.length; i++) {
        if (gamepadBindings[i] === e.gamepad.index) {
            gamepadBindings[i] = null;
        }
    }
    if (typeof onGamepadDisconnected === 'function') {
        onGamepadDisconnected(e.gamepad);
    }
});

// Screen Wake Lock helper (prevents screen dimming / fullscreen drop while idle during matches)
let _wakeLockSentinel = null;
async function requestScreenWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock || _wakeLockSentinel) return;
    if (document.hidden) return;
    try {
        const sentinel = await navigator.wakeLock.request('screen');
        _wakeLockSentinel = sentinel;
        sentinel.addEventListener('release', () => {
            if (_wakeLockSentinel === sentinel) _wakeLockSentinel = null;
        });
    } catch (_) {
        // Silently ignore unsupported or denied wake lock requests
    }
}

function releaseScreenWakeLock() {
    if (_wakeLockSentinel) {
        const s = _wakeLockSentinel;
        _wakeLockSentinel = null;
        s.release().catch(() => {});
    }
}

// Update DOM slider values once loaded
document.addEventListener('DOMContentLoaded', () => {
    const sliderFloating = document.getElementById('volume-range-floating');
    if (sliderFloating) {
        sliderFloating.value = masterVolume;
    }
    const sliderMusic = document.getElementById('slider-music');
    if (sliderMusic) {
        sliderMusic.value = musicVolume;
    }
    const sliderSfx = document.getElementById('slider-sfx');
    if (sliderSfx) {
        sliderSfx.value = sfxVolume;
    }

    // --- Mobile Touch Controls Binding ---
    if (window.lucide && lucide.createIcons) {
        try { lucide.createIcons(); } catch (err) {}
    }

    const mobileControlsEl = document.getElementById('mobile-controls');
    if (mobileControlsEl) {
        mobileControlsEl.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    const joystickZone = document.querySelector('.touch-joystick-zone');
    const joystickEl = document.getElementById('touch-joystick');
    const joystickKnob = document.getElementById('joystick-knob');
    const joyIndicators = joystickEl ? {
        up: joystickEl.querySelector('.joy-up'),
        down: joystickEl.querySelector('.joy-down'),
        left: joystickEl.querySelector('.joy-left'),
        right: joystickEl.querySelector('.joy-right')
    } : {};

    let joystickTouchId = null;
    let joystickOrigin = { cx: 0, cy: 0, maxR: 48 };

    const setJoystickVisual = (dx, dy, dirs) => {
        if (joystickKnob) {
            joystickKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
        }
        if (joyIndicators.up) joyIndicators.up.classList.toggle('active', !!dirs.up);
        if (joyIndicators.down) joyIndicators.down.classList.toggle('active', !!dirs.down);
        if (joyIndicators.left) joyIndicators.left.classList.toggle('active', !!dirs.left);
        if (joyIndicators.right) joyIndicators.right.classList.toggle('active', !!dirs.right);
    };

    const resetJoystick = () => {
        joystickTouchId = null;
        mobileInputState.left = false;
        mobileInputState.right = false;
        mobileInputState.up = false;
        mobileInputState.down = false;
        if (joystickEl) joystickEl.classList.remove('active');
        setJoystickVisual(0, 0, {});
    };

    const applyJoystickPoint = (clientX, clientY) => {
        const dx = clientX - joystickOrigin.cx;
        const dy = clientY - joystickOrigin.cy;
        const dist = Math.hypot(dx, dy);
        const maxR = joystickOrigin.maxR;
        const clamped = dist > maxR ? maxR : dist;
        const scale = dist > 0 ? (clamped / dist) : 0;
        const kx = dx * scale;
        const ky = dy * scale;

        const deadzone = maxR * 0.22;
        let left = false, right = false, up = false, down = false;
        if (dist >= deadzone) {
            // 8-way sectors of 45 degrees each (22.5 deg half-width)
            const angle = Math.atan2(dy, dx); // -PI..PI (0=right, PI/2=down, -PI/2=up)
            const deg = angle * (180 / Math.PI);
            if (deg > -67.5 && deg < 67.5) right = true;
            if (deg > 112.5 || deg < -112.5) left = true;
            if (deg > 22.5 && deg < 157.5) down = true;
            if (deg < -22.5 && deg > -157.5) up = true;
        }

        mobileInputState.left = left;
        mobileInputState.right = right;
        mobileInputState.up = up;
        mobileInputState.down = down;
        setJoystickVisual(kx, ky, { left, right, up, down });
    };

    if (joystickZone && joystickEl) {
        joystickZone.addEventListener('touchstart', (e) => {
            e.preventDefault();
            if (joystickTouchId !== null) return;
            const touch = e.changedTouches[0];
            if (!touch) return;
            const rect = joystickEl.getBoundingClientRect();
            joystickOrigin = {
                cx: rect.left + rect.width * 0.5,
                cy: rect.top + rect.height * 0.5,
                maxR: Math.max(28, rect.width * 0.36)
            };
            joystickTouchId = touch.identifier;
            joystickEl.classList.add('active');
            applyJoystickPoint(touch.clientX, touch.clientY);
            if (typeof initAudio === 'function') initAudio();
        }, { passive: false });

        joystickZone.addEventListener('touchmove', (e) => {
            if (joystickTouchId === null) return;
            for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                if (t.identifier === joystickTouchId) {
                    e.preventDefault();
                    applyJoystickPoint(t.clientX, t.clientY);
                    return;
                }
            }
        }, { passive: false });

        const endJoystickTouch = (e) => {
            if (joystickTouchId === null) return;
            for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === joystickTouchId) {
                    e.preventDefault();
                    resetJoystick();
                    return;
                }
            }
        };
        joystickZone.addEventListener('touchend', endJoystickTouch, { passive: false });
        joystickZone.addEventListener('touchcancel', endJoystickTouch, { passive: false });
    }

    // Action buttons (right side): multi-touch + smooth thumb slide using cached rects (zero elementFromPoint!)
    const actionsContainer = document.getElementById('touch-actions');
    const actionBtns = actionsContainer ? Array.from(actionsContainer.querySelectorAll('.touch-btn')) : [];
    const activeActionTouches = new Map(); // touchId -> button element
    let cachedActionRects = [];

    const refreshActionRects = () => {
        cachedActionRects = actionBtns.map(btn => {
            const r = btn.getBoundingClientRect();
            return {
                btn,
                key: btn.getAttribute('data-key'),
                cx: r.left + r.width * 0.5,
                cy: r.top + r.height * 0.5,
                hitR: Math.max(r.width, r.height) * 0.68
            };
        });
    };

    const findNearestActionBtn = (x, y) => {
        let best = null;
        let bestDist = Infinity;
        for (let i = 0; i < cachedActionRects.length; i++) {
            const info = cachedActionRects[i];
            const d = Math.hypot(x - info.cx, y - info.cy);
            if (d <= info.hitR && d < bestDist) {
                bestDist = d;
                best = info.btn;
            }
        }
        return best;
    };

    const syncActionButtonsState = () => {
        mobileInputState.jump = false;
        mobileInputState.attackA = false;
        mobileInputState.attackB = false;
        mobileInputState.shield = false;
        mobileInputState.grab = false;

        const pressedBtns = new Set(activeActionTouches.values());
        for (let i = 0; i < actionBtns.length; i++) {
            const btn = actionBtns[i];
            const isPressed = pressedBtns.has(btn);
            btn.classList.toggle('active', isPressed);
            if (isPressed) {
                const rawKey = btn.getAttribute('data-key');
                if (rawKey) mobileInputState[rawKey] = true;
            }
        }
    };

    if (actionsContainer && actionBtns.length > 0) {
        actionsContainer.addEventListener('touchstart', (e) => {
            e.preventDefault();
            refreshActionRects();
            for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                const btn = findNearestActionBtn(t.clientX, t.clientY);
                if (btn) activeActionTouches.set(t.identifier, btn);
            }
            syncActionButtonsState();
            if (typeof initAudio === 'function') initAudio();
        }, { passive: false });

        actionsContainer.addEventListener('touchmove', (e) => {
            e.preventDefault();
            for (let i = 0; i < e.changedTouches.length; i++) {
                const t = e.changedTouches[i];
                if (!activeActionTouches.has(t.identifier)) continue;
                const btn = findNearestActionBtn(t.clientX, t.clientY);
                if (btn) {
                    activeActionTouches.set(t.identifier, btn);
                } else {
                    activeActionTouches.delete(t.identifier);
                }
            }
            syncActionButtonsState();
        }, { passive: false });

        const endActionTouches = (e) => {
            e.preventDefault();
            for (let i = 0; i < e.changedTouches.length; i++) {
                activeActionTouches.delete(e.changedTouches[i].identifier);
            }
            syncActionButtonsState();
        };
        actionsContainer.addEventListener('touchend', endActionTouches, { passive: false });
        actionsContainer.addEventListener('touchcancel', endActionTouches, { passive: false });
    }

    const resetAllTouchInputs = () => {
        resetJoystick();
        activeActionTouches.clear();
        syncActionButtonsState();
    };
    window.addEventListener('blur', resetAllTouchInputs);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            resetAllTouchInputs();
        } else if (typeof gameEngine !== 'undefined' && gameEngine && gameEngine.running) {
            requestScreenWakeLock();
        }
    });

    // --- Mobile Rotation Prompt & Fullscreen API ---
    const isMobileDevice = () => {
        const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        const smallTouch = (navigator.maxTouchPoints > 0) && Math.min(window.screen.width || 9999, window.screen.height || 9999) <= 900;
        return coarse || smallTouch;
    };

    const isFullscreenActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

    const enterFullscreenAndLandscape = async () => {
        const docEl = document.documentElement;
        try {
            if (!isFullscreenActive()) {
                if (docEl.requestFullscreen) {
                    try {
                        await docEl.requestFullscreen({ navigationUI: 'hide' });
                    } catch (_) {
                        await docEl.requestFullscreen();
                    }
                } else if (docEl.webkitRequestFullscreen) {
                    await docEl.webkitRequestFullscreen();
                }
            }
            // Wait briefly for fullscreen transition to settle before locking orientation
            if (isFullscreenActive() && screen.orientation && screen.orientation.lock) {
                setTimeout(() => {
                    if (isFullscreenActive() && screen.orientation && screen.orientation.lock) {
                        screen.orientation.lock('landscape').catch(() => {});
                    }
                }, 120);
            }
        } catch (err) {
            console.warn("Could not force landscape fullscreen:", err);
        }
    };

    const exitFullscreenSafe = async () => {
        try {
            if (document.exitFullscreen) {
                await document.exitFullscreen();
            } else if (document.webkitExitFullscreen) {
                await document.webkitExitFullscreen();
            }
        } catch (err) {
            console.warn("Could not exit fullscreen:", err);
        }
    };

    const btnFullscreenToggle = document.getElementById('btn-fullscreen-toggle');
    const updateFullscreenButton = () => {
        if (!btnFullscreenToggle) return;
        const active = isFullscreenActive();
        const label = active ? 'Salir de pantalla completa' : 'Activar pantalla completa';
        btnFullscreenToggle.setAttribute('data-fs', active ? 'on' : 'off');
        btnFullscreenToggle.setAttribute('title', label);
        btnFullscreenToggle.setAttribute('aria-label', label);
    };

    if (btnFullscreenToggle) {
        btnFullscreenToggle.addEventListener('click', async () => {
            if (isFullscreenActive()) {
                await exitFullscreenSafe();
            } else {
                await enterFullscreenAndLandscape();
            }
            updateFullscreenButton();
        });
        updateFullscreenButton();
    }

    document.addEventListener('fullscreenchange', updateFullscreenButton);
    document.addEventListener('webkitfullscreenchange', updateFullscreenButton);

    let rotationPromptDismissed = false;
    let orientationTimer = null;

    const isTextInputFocused = () => {
        const el = document.activeElement;
        if (!el) return false;
        const tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const checkOrientation = () => {
        const prompt = document.getElementById('mobile-rotation-prompt');
        if (!prompt) return;
        if (!isMobileDevice()) {
            prompt.classList.add('hidden');
            return;
        }
        const isLandscape = window.innerWidth >= window.innerHeight;
        if (isLandscape) {
            // Once the user has played/viewed in landscape, never re-block them with the prompt on transient fullscreen exits
            rotationPromptDismissed = true;
            prompt.classList.add('hidden');
            return;
        }
        // Never interrupt an active match, text entry (virtual keyboard), or after user accepted/dismissed the prompt
        const matchRunning = (typeof gameEngine !== 'undefined' && gameEngine && gameEngine.running);
        if (rotationPromptDismissed || isTextInputFocused() || matchRunning) {
            prompt.classList.add('hidden');
            return;
        }
        prompt.classList.remove('hidden');
    };

    const scheduleOrientationCheck = () => {
        if (orientationTimer) clearTimeout(orientationTimer);
        orientationTimer = setTimeout(checkOrientation, 180);
    };

    const btnForceLandscape = document.getElementById('btn-force-landscape');
    if (btnForceLandscape) {
        btnForceLandscape.addEventListener('click', async () => {
            rotationPromptDismissed = true;
            await enterFullscreenAndLandscape();
            const prompt = document.getElementById('mobile-rotation-prompt');
            if (prompt) prompt.classList.add('hidden');
            updateFullscreenButton();
        });
    }

    const btnDismissRotation = document.getElementById('btn-dismiss-rotation');
    if (btnDismissRotation) {
        btnDismissRotation.addEventListener('click', () => {
            rotationPromptDismissed = true;
            const prompt = document.getElementById('mobile-rotation-prompt');
            if (prompt) prompt.classList.add('hidden');
        });
    }

    checkOrientation();
    window.addEventListener('resize', scheduleOrientationCheck);
    window.addEventListener('orientationchange', scheduleOrientationCheck);
});
