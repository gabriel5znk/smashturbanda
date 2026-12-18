const GAME_VERSION = '26.09.03';
// TODO: Reemplaza esto con la URL de tu Cloudflare Worker (ej. 'https://smashturbanda-turn.tu-usuario.workers.dev')
const TURN_BACKEND_URL = 'https://smashturbanda-turn.gabriel-marcelo-munoz.workers.dev/';

let peer = null;
let connections = []; // Array of guest connections (on Host)
let connection = null;  // Connection to Host (on Guest)
let isHost = false;
let myId = null;
let guestIndex = null; // Guest assigned index (1, 2, or 3)
let lobbyPlayersState = []; // Holds current lobby name/chars state
let roomCode = null;
let selectedTeamLocal = 1;
let isReadyLocal = false;
let teamsEnabledLocal = false;
let lastSentInputs = null;

let cachedPlayersConfig = null;
let cachedStocksLimit = 3;
let cachedTimeLimit = 2;
let cachedTeamsEnabled = false;
let cachedGameMode = 'vs_local';
let countdownInterval = null;
let countdownTimeLeft = 6.7;
let isStageSelectActive = false;

const actualChars = ['balanceado', 'veloz', 'pesado', 'zoner', 'volador', 'blitzcrank', 'yone', 'bomberman', 'terranova', 'sett'];
function getRandomChar() {
    return actualChars[Math.floor(Math.random() * actualChars.length)];
}

const originalPlaySoundFile = (typeof playSoundFile === 'function') ? playSoundFile : null;
if (originalPlaySoundFile) {
    playSoundFile = function (filePath, durationMs = null) {
        originalPlaySoundFile(filePath, durationMs);
        if (gameEngine && gameEngine.mode === 'vs_online' && isHost) {
            if (filePath.includes('fernan-embestida')) {
                broadcast({ type: 'play_sound', filePath, durationMs });
            }
        }
    };
}

function cleanupPeer() {
    if (connection) {
        try { connection.close(); } catch (e) { }
        connection = null;
    }
    if (connections && connections.length > 0) {
        connections.forEach(conn => {
            if (conn) {
                try { conn.close(); } catch (e) { }
            }
        });
        connections = [];
    }
    if (peer) {
        try { peer.destroy(); } catch (e) { }
        peer = null;
    }
    isHost = false;
    myId = null;
    guestIndex = null;
    lobbyPlayersState = [];
    roomCode = null;
    selectedTeamLocal = 1;
    isReadyLocal = false;
    teamsEnabledLocal = false;
    lastSentInputs = null;
    cachedPlayersConfig = null;
    cachedStocksLimit = 3;
    cachedTimeLimit = 2;
    cachedTeamsEnabled = false;
    cachedGameMode = 'vs_local';
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = null;
    isStageSelectActive = false;
    const stageSelOver = document.getElementById('menu-stage-select');
    if (stageSelOver) stageSelOver.classList.add('hidden');
}

// Initialize PeerJS connection
async function initMultiplayer(asHost = true) {
    cleanupPeer();

    const generateRoomCode = () => Math.floor(1000 + Math.random() * 9000).toString();

    // Default STUN servers for public IP discovery (NAT traversal).
    let iceServers = [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
    ];

    // Try to fetch dynamic TURN credentials from your secure Cloudflare Worker backend
    if (TURN_BACKEND_URL) {
        try {
            const resp = await fetch(TURN_BACKEND_URL);
            if (resp.ok) {
                const meteredServers = await resp.json();
                if (Array.isArray(meteredServers)) {
                    // Agrupar todas las URLs de TURN bajo el mismo username/credential
                    // y añadir el puerto 3478 estándar para evadir bloqueos de ISP en móviles.
                    let turnUrls = [];
                    let username = '';
                    let credential = '';
                    
                    meteredServers.forEach(server => {
                        if (server.urls && typeof server.urls === 'string' && server.urls.startsWith('turn')) {
                            turnUrls.push(server.urls);
                            if (server.urls.includes(':80')) {
                                turnUrls.push(server.urls.replace(':80', ':3478')); // Añadir puerto estándar
                            }
                            username = server.username || username;
                            credential = server.credential || credential;
                        } else if (server.urls) {
                            // Añadir STUNs extra que vengan de Metered
                            iceServers.push(server);
                        }
                    });

                    if (turnUrls.length > 0) {
                        iceServers.push({
                            urls: turnUrls,
                            username: username,
                            credential: credential
                        });
                        console.log('[DEBUG] Fetched Metered.ca dynamic TURN credentials and bundled URLs:', turnUrls);
                    }
                } else if (meteredServers.error) {
                    console.error('[DEBUG] Metered.ca API returned an error JSON:', meteredServers.error);
                } else {
                    // Fallback para un solo objeto
                    iceServers.push(meteredServers);
                    console.log('[DEBUG] Fetched Metered.ca single TURN credential');
                }

                // Añadir el OpenRelay oficial gratuito de Metered como último recurso
                iceServers.push({
                    urls: ["turn:openrelay.metered.ca:80", "turn:openrelay.metered.ca:443", "turn:openrelay.metered.ca:443?transport=tcp"],
                    username: "openrelayproject",
                    credential: "openrelayproject"
                });

            } else {
                console.warn('[DEBUG] Metered.ca API returned HTTP', resp.status, '- falling back to Open Relay.');
            }
        } catch (err) {
            console.warn('[DEBUG] Failed to fetch Metered.ca API credentials:', err.message, '- falling back to Open Relay.');
        }
    }

    // If no dynamic TURN is configured, we only have STUN. 
    if (!TURN_BACKEND_URL && !customUrl) {
        console.warn('[DEBUG] No TURN server configured. P2P connection may fail on mobile networks or strict NATs. Developer needs to set TURN_BACKEND_URL.');
    }

    // Add custom user-configured TURN server if present (overrides/supplements the above)
    const customUrl = localStorage.getItem('smashturbanda_turn_url');
    const customUser = localStorage.getItem('smashturbanda_turn_username');
    const customCred = localStorage.getItem('smashturbanda_turn_credential');
    if (customUrl && customUser && customCred) {
        console.log("[DEBUG] Found Custom User TURN Server in localStorage:", customUrl);
        const urlsList = customUrl.split(',').map(u => u.trim());
        iceServers.push({
            urls: urlsList,
            username: customUser,
            credential: customCred
        });
    }

    console.log("[DEBUG] Configured ICE Servers Details:", JSON.stringify(iceServers, null, 2));

    const tryConnect = (code) => {
        const peerOptions = {
            debug: 3,
            host: '0.peerjs.com',
            port: 443,
            secure: true,
            config: {
                iceServers: iceServers
            }
        };
        console.log(`[DEBUG] Attempting PeerJS creation. As Host: ${asHost}, Options:`, peerOptions);

        if (asHost) {
            const customId = 'smashturbanda-' + code;
            peer = new Peer(customId, peerOptions);
        } else {
            peer = new Peer(peerOptions);
        }

        peer.on('open', (id) => {
            console.log(`[DEBUG] PeerJS instance OPEN. Assigned ID: ${id}`);
            if (asHost) {
                if (id.startsWith('smashturbanda-')) {
                    const actualCode = id.substring('smashturbanda-'.length);
                    myId = actualCode;
                    roomCode = actualCode;
                } else {
                    myId = id;
                    roomCode = id;
                }
                document.getElementById('my-id').textContent = roomCode;
                showToast("¡Lobby listo! Código: " + roomCode);
            } else {
                myId = id;
            }
        });

        // ESCENARIO A: Alguien se conecta a nosotros (Anfitrión / Host)
        peer.on('connection', (conn) => {
            console.log(`[DEBUG] Host received connection request from: ${conn.peer}`);
            if (typeof debugConnection === 'function') debugConnection(conn, "Host-Side");

            if (connections.length >= 3) {
                const rejectLobby = () => {
                    conn.send({ type: 'lobby_full' });
                    setTimeout(() => conn.close(), 500);
                };
                if (conn.open) {
                    rejectLobby();
                } else {
                    conn.on('open', rejectLobby);
                }
                return;
            }

            isHost = true;
            connections.push(conn);

            const handleOpenConnection = () => {
                showToast(`¡Jugador ${connections.length + 1} conectado!`);
                document.getElementById('menu-lobby').classList.add('hidden');
                document.getElementById('menu-css').classList.remove('hidden');

                // Send version check
                conn.send({
                    type: 'version_check',
                    version: GAME_VERSION
                });

                // Assign index to guest
                conn.send({
                    type: 'assign_player',
                    playerIndex: connections.length // 1, 2, or 3
                });

                // Send updated lobby state to all
                sendLobbySync();
            };

            if (conn.open) {
                handleOpenConnection();
            } else {
                conn.on('open', handleOpenConnection);
            }

            conn.on('data', (data) => {
                handleReceivedData(data, conn);
            });

            conn.on('close', () => {
                showToast("Un oponente se ha desconectado");
                const idx = connections.indexOf(conn);
                if (idx !== -1) {
                    connections.splice(idx, 1);
                    // Re-assign indices to remaining guests
                    connections.forEach((c, i) => {
                        c.send({
                            type: 'assign_player',
                            playerIndex: i + 1
                        });
                    });
                }
                if (gameEngine.running) {
                    gameEngine.running = false;
                    setTimeout(() => window.location.reload(), 1500);
                } else {
                    sendLobbySync();
                }
            });
        });

        peer.on('error', (err) => {
            console.error("PeerJS error:", err);
            if (asHost && err.type === 'unavailable-id') {
                console.log("ID taken, retrying with new code...");
                peer.destroy();
                peer = null;
                tryConnect(generateRoomCode());
            } else {
                showToast(`Error de conexión: ${err.type}`);
                const connectBtn = document.getElementById('btn-connect-peer');
                if (connectBtn) {
                    connectBtn.textContent = 'Conectar a Sala';
                    connectBtn.disabled = false;
                }
            }
        });
    };

    tryConnect(asHost ? generateRoomCode() : null);
}

// Permite usar la tecla Enter en el input de conectar a sala
document.getElementById('peer-id-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        document.getElementById('btn-connect-peer').click();
    }
});

// ESCENARIO B: Nos conectamos a alguien (Invitado / Guest)
document.getElementById('btn-connect-peer').addEventListener('click', () => {
    const code = document.getElementById('peer-id-input').value.trim();
    if (!code || code.length < 4) {
        showToast("Por favor introduce un código de sala válido");
        return;
    }

    const connectBtn = document.getElementById('btn-connect-peer');
    connectBtn.textContent = "Conectando...";
    connectBtn.disabled = true;

    showToast("Conectando...");
    const targetPeerId = (code.length === 4 && !isNaN(code)) ? ('smashturbanda-' + code) : code;
    console.log(`[DEBUG] Guest attempting to connect to: ${targetPeerId}`);

    if (!peer || peer.destroyed) {
        showToast("Error: El cliente P2P no está inicializado. Inténtalo de nuevo.");
        connectBtn.textContent = "Conectar a Sala";
        connectBtn.disabled = false;
        return;
    }
    if (!peer.open) {
        showToast("El cliente P2P aún se está registrando en el servidor de señales. Espera un segundo e inténtalo de nuevo.");
        connectBtn.textContent = "Conectar a Sala";
        connectBtn.disabled = false;
        return;
    }

    connection = peer.connect(targetPeerId);
    if (typeof debugConnection === 'function') debugConnection(connection, "Guest-Side");
    isHost = false;

    let connectionOpened = false;

    connection.on('open', () => {
        connectionOpened = true;
        roomCode = code;
        showToast("Conectado con el servidor. Esperando asignación...");

        // Send version check
        connection.send({
            type: 'version_check',
            version: GAME_VERSION
        });

        document.getElementById('menu-lobby').classList.add('hidden');
        document.getElementById('menu-css').classList.remove('hidden');
        connectBtn.textContent = "Conectar a Sala";
        connectBtn.disabled = false;
    });

    connection.on('data', (data) => {
        handleReceivedData(data, connection);
    });

    connection.on('close', () => {
        showToast("Conexión perdida con el host");
        gameEngine.running = false;
        connectBtn.textContent = "Conectar a Sala";
        connectBtn.disabled = false;
        setTimeout(() => {
            window.location.reload();
        }, 1500);
    });

    connection.on('error', (err) => {
        console.error("Connection error:", err);
        showToast("Error de conexión. Inténtalo de nuevo.");
        connectBtn.textContent = "Conectar a Sala";
        connectBtn.disabled = false;
    });

    // Connection timeout: if not connected in 15s, notify the user
    setTimeout(() => {
        if (!connectionOpened && connectBtn.disabled) {
            showToast("No se pudo conectar. Verifica el código e inténtalo de nuevo.");
            connectBtn.textContent = "Conectar a Sala";
            connectBtn.disabled = false;
            try { connection.close(); } catch (e) { }
        }
    }, 15000);
});

function showToast(msg) {
    const toast = document.getElementById('toast');
    if (toast) {
        toast.textContent = msg;
        toast.classList.remove('hidden');
        setTimeout(() => {
            toast.classList.add('hidden');
        }, 4000);
    }
}

// Syncing CSS selection state
let selectedCharLocal = 'balanceado';
let selectedCharRemote = 'veloz';
let selectedNameLocal = null;
let selectedNameRemote = null;
let selectedStageLocal = null;
let selectedStageRemote = null;
let selectedModeLocal = 'stocks';
let cssReadyLocal = false;
let cssReadyRemote = false;

// ==================================================
// Local multiplayer state (2-4 players)
// ==================================================
// Each entry: { char, name, gamepadIndex (null=keyboard) }
let localPlayers = [
    { char: 'balanceado', name: null, gamepadIndex: null },
    { char: 'veloz', name: null, gamepadIndex: null }
];
// Index of the player currently selecting (0-3)
let localActivePlayerIndex = 0;
// CSS gamepad polling interval
let cssGamepadPollInterval = null;

const PLAYER_COLORS = ['#00ccff', '#ff0055', '#ffcc00', '#00ff00'];
const PLAYER_COLOR_NAMES = ['Azul', 'Rojo', 'Amarillo', 'Verde'];


// Initialize CSS Listeners once on script load
function initCSSListeners() {
    // Character selection listeners
    document.querySelectorAll('.char-card').forEach(card => {
        card.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (gameEngine.mode !== 'vs_online' && gameEngine.mode !== 'vs_local') {
                const char = card.getAttribute('data-char');
                selectedCharRemote = char;
                playSynthSound('jump');
                updateCSSVisuals();
            }
        });

        card.addEventListener('click', (e) => {
            const char = card.getAttribute('data-char');
            playSynthSound('jump');

            if (gameEngine.mode === 'vs_online') {
                selectedCharLocal = char;
                if (isReadyLocal) {
                    isReadyLocal = false;
                    const btn = document.getElementById('btn-css-ready');
                    if (btn) {
                        btn.textContent = '¡Listo!';
                        btn.classList.remove('danger');
                        btn.classList.add('primary');
                    }
                }
                sendCSSState();
            } else if (gameEngine.mode === 'vs_local') {
                // Local: assign to currently active player
                localPlayers[localActivePlayerIndex].char = char;
                // Advance to next player if not already last
                if (localActivePlayerIndex < localPlayers.length - 1) {
                    localActivePlayerIndex++;
                }
            } else {
                if (e.shiftKey) {
                    selectedCharRemote = char;
                } else {
                    selectedCharLocal = char;
                }
            }
            updateCSSVisuals();
        });
    });

    // Name selection listeners
    document.querySelectorAll('.name-card').forEach(card => {
        card.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (gameEngine.mode !== 'vs_online') {
                const name = card.getAttribute('data-name');
                if (selectedNameLocal === name) selectedNameLocal = null;
                selectedNameRemote = (selectedNameRemote === name) ? null : name;
                playSynthSound('jump');
                updateCSSVisuals();
            }
        });

        card.addEventListener('click', (e) => {
            const name = card.getAttribute('data-name');
            playSynthSound('jump');

            if (gameEngine.mode === 'vs_online') {
                // Check if taken by another player
                const takenByOther = lobbyPlayersState.some((player, idx) => {
                    const isMe = isHost ? (idx === 0) : (idx === guestIndex);
                    return player.customName === name && !isMe;
                });
                if (takenByOther) return; // Do not allow selection

                selectedNameLocal = (selectedNameLocal === name) ? null : name;
                sendCSSState();
            } else if (gameEngine.mode === 'vs_local') {
                // Local: assign name to active player (toggle off if same name)
                const ap = localPlayers[localActivePlayerIndex];
                // Remove this name from other players first
                localPlayers.forEach((lp, i) => {
                    if (i !== localActivePlayerIndex && lp.name === name) lp.name = null;
                });
                ap.name = (ap.name === name) ? null : name;
            } else {
                if (e.shiftKey) {
                    if (selectedNameLocal === name) selectedNameLocal = null;
                    selectedNameRemote = (selectedNameRemote === name) ? null : name;
                } else {
                    if (selectedNameRemote === name) selectedNameRemote = null;
                    selectedNameLocal = (selectedNameLocal === name) ? null : name;
                }
            }
            updateCSSVisuals();
        });
    });

    // Stage voting listeners
    document.querySelectorAll('.stage-vote-card').forEach(card => {
        card.addEventListener('click', () => {
            if (!isStageSelectActive) return;
            selectedStageLocal = card.getAttribute('data-stage');
            playSynthSound('shield');

            document.querySelectorAll('.stage-vote-card').forEach(c => c.classList.remove('selected'));
            card.classList.add('selected');

            if (gameEngine.mode === 'vs_online') {
                if (isHost) {
                    updateStageVotes();
                } else {
                    if (connection && connection.open) {
                        connection.send({
                            type: 'stage_vote',
                            stage: selectedStageLocal
                        });
                    }
                }
            } else {
                updateStageVotes();
            }
        });
    });

    // Mode listener
    document.getElementById('game-mode-select').addEventListener('change', (e) => {
        if (gameEngine.mode === 'vs_online' && !isHost) {
            showToast("Solo el Host configura las reglas");
            // Revert value
            document.getElementById('game-mode-select').value = selectedModeLocal;
            return;
        }
        selectedModeLocal = e.target.value;

        // Toggle limits UI
        if (selectedModeLocal === 'stocks') {
            document.getElementById('stocks-limit-label').style.display = 'flex';
            document.getElementById('time-limit-label').style.display = 'none';
        } else {
            document.getElementById('stocks-limit-label').style.display = 'none';
            document.getElementById('time-limit-label').style.display = 'flex';
        }

        if (gameEngine.mode === 'vs_online') {
            sendCSSState();
        }
    });

    // Teams mode select listener
    document.getElementById('game-teams-select').addEventListener('change', (e) => {
        if (gameEngine.mode === 'vs_online' && !isHost) {
            showToast("Solo el Host configura las reglas");
            document.getElementById('game-teams-select').value = teamsEnabledLocal ? "on" : "off";
            return;
        }
        teamsEnabledLocal = (e.target.value === 'on');
        const teamSelCont = document.getElementById('css-teams-control-container');
        if (teamSelCont) {
            teamSelCont.style.display = teamsEnabledLocal ? 'flex' : 'none';
        }
        if (gameEngine.mode === 'vs_online') {
            sendCSSState();
        } else {
            updateCSSVisuals();
        }
    });

    // Local team selection listener
    document.getElementById('css-team-select').addEventListener('change', (e) => {
        selectedTeamLocal = parseInt(e.target.value);
        if (gameEngine.mode === 'vs_online') {
            sendCSSState();
        } else {
            updateCSSVisuals();
        }
    });

    // Ready toggle button listener
    document.getElementById('btn-css-ready').addEventListener('click', () => {
        isReadyLocal = !isReadyLocal;
        const btn = document.getElementById('btn-css-ready');
        if (isReadyLocal) {
            btn.textContent = "No Listo";
            btn.classList.remove('primary');
            btn.classList.add('danger');
        } else {
            btn.textContent = "¡Listo!";
            btn.classList.remove('danger');
            btn.classList.add('primary');
        }
        sendCSSState();
    });

    // Stocks limit listener
    document.getElementById('game-stocks-select').addEventListener('change', () => {
        if (gameEngine.mode === 'vs_online' && !isHost) {
            showToast("Solo el Host configura las reglas");
            return;
        }
        if (gameEngine.mode === 'vs_online') {
            sendCSSState();
        }
    });

    // Time limit listener
    document.getElementById('game-time-select').addEventListener('change', () => {
        if (gameEngine.mode === 'vs_online' && !isHost) {
            showToast("Solo el Host configura las reglas");
            return;
        }
        if (gameEngine.mode === 'vs_online') {
            sendCSSState();
        }
    });
}

function updateCSSVisuals() {
    const isOnline = (gameEngine.mode === 'vs_online');
    const isLocal = (gameEngine.mode === 'vs_local');

    const onlineHeader = document.getElementById('css-online-header');
    const teamsCtrl = document.getElementById('css-teams-control-container');
    const playersListCont = document.getElementById('css-players-list-container');
    const roomCodeVal = document.getElementById('css-room-code-val');
    const readyBtn = document.getElementById('btn-css-ready');
    const startBtn = document.getElementById('btn-css-start');

    if (isOnline) {
        if (onlineHeader) onlineHeader.style.display = 'flex';
        if (teamsCtrl) teamsCtrl.style.display = teamsEnabledLocal ? 'flex' : 'none';
        if (playersListCont) playersListCont.style.display = 'flex';
        if (roomCodeVal) roomCodeVal.textContent = roomCode || '----';

        // Render players list dynamically
        const playersList = document.getElementById('css-players-list');
        if (playersList) {
            playersList.replaceChildren();
            lobbyPlayersState.forEach((player, idx) => {
                const row = document.createElement('div');
                row.className = 'player-slot-row';

                const left = document.createElement('div');
                left.style.display = 'flex';
                left.style.gap = '10px';
                left.style.alignItems = 'center';

                const nameSpan = document.createElement('span');
                nameSpan.className = 'player-slot-name';
                nameSpan.textContent = player.name;
                left.appendChild(nameSpan);

                const charSpan = document.createElement('span');
                charSpan.className = 'player-slot-char';
                const charName = player.char === 'random' ? 'Aleatorio' : CHARACTERS[player.char].name;
                charSpan.textContent = `(${charName})`;
                left.appendChild(charSpan);

                if (teamsEnabledLocal) {
                    const teamSpan = document.createElement('span');
                    teamSpan.className = `player-slot-team team-${player.team}-badge`;
                    teamSpan.textContent = player.team;
                    left.appendChild(teamSpan);
                }

                row.appendChild(left);

                const statusSpan = document.createElement('span');
                statusSpan.className = `status-badge ${player.ready ? 'status-ready' : 'status-not-ready'}`;
                statusSpan.textContent = player.ready ? 'Listo' : 'No Listo';
                row.appendChild(statusSpan);

                playersList.appendChild(row);
            });
        }

        // Disable pelear button if someone is not ready (excluding host)
        const allGuestsReady = lobbyPlayersState.slice(1).every(p => p.ready);
        if (isHost) {
            if (readyBtn) readyBtn.style.display = 'none';
            if (startBtn) {
                startBtn.style.display = 'block';
                startBtn.disabled = !allGuestsReady;
                startBtn.textContent = allGuestsReady ? "¡Pelear!" : "Esperando jugadores...";
            }
        } else {
            if (readyBtn) readyBtn.style.display = 'block';
            if (startBtn) startBtn.style.display = 'none';
        }
    } else if (isLocal) {
        // Local mode: show sidebar with player list, add/remove buttons, active player highlight
        if (onlineHeader) onlineHeader.style.display = 'none';
        if (teamsCtrl) teamsCtrl.style.display = 'none';
        if (playersListCont) playersListCont.style.display = 'flex';
        if (readyBtn) readyBtn.style.display = 'none';
        if (startBtn) {
            startBtn.style.display = 'block';
            startBtn.disabled = false;
            startBtn.textContent = '¡Pelear!';
        }

        // Update sidebar header to say "Jugadores"
        const sidebarHeader = playersListCont ? playersListCont.querySelector('h3') : null;
        if (sidebarHeader) sidebarHeader.textContent = 'Jugadores Locales';

        // Render local player slots
        renderLocalPlayersSidebar();
    } else {
        if (onlineHeader) onlineHeader.style.display = 'none';
        if (teamsCtrl) teamsCtrl.style.display = 'none';
        if (playersListCont) playersListCont.style.display = 'none';
        if (readyBtn) readyBtn.style.display = 'none';
        if (startBtn) {
            startBtn.style.display = 'block';
            startBtn.disabled = false;
            startBtn.textContent = "¡Pelear!";
        }
    }

    // Reset selections
    document.querySelectorAll('.char-card').forEach(card => {
        card.className = 'char-card';
    });
    document.querySelectorAll('.name-card').forEach(card => {
        card.className = 'name-card';
    });

    if (isOnline) {
        lobbyPlayersState.forEach((player, idx) => {
            const card = document.querySelector(`.char-card[data-char="${player.char}"]`);
            if (card) {
                card.classList.add(`selected-p${idx + 1}`);
            }

            if (player.customName) {
                const nCard = document.querySelector(`.name-card[data-name="${player.customName}"]`);
                if (nCard) {
                    nCard.classList.add(`selected-p${idx + 1}`);
                }
            }
        });

        // Disable names selected by other players
        document.querySelectorAll('.name-card').forEach(nCard => {
            const name = nCard.getAttribute('data-name');
            const takenByOther = lobbyPlayersState.some((player, idx) => {
                const isMe = isHost ? (idx === 0) : (idx === guestIndex);
                return player.customName === name && !isMe;
            });
            if (takenByOther) {
                nCard.classList.add('disabled');
            }
        });
    } else if (isLocal) {
        // Mark each player's selections on char/name cards
        localPlayers.forEach((lp, idx) => {
            if (lp.char) {
                const card = document.querySelector(`.char-card[data-char="${lp.char}"]`);
                if (card) card.classList.add(`selected-p${idx + 1}`);
            }
            if (lp.name) {
                const nCard = document.querySelector(`.name-card[data-name="${lp.name}"]`);
                if (nCard) nCard.classList.add(`selected-p${idx + 1}`);
            }
        });
    } else {
        if (!selectedCharRemote) selectedCharRemote = 'veloz';

        document.querySelectorAll('.char-card').forEach(card => {
            const char = card.getAttribute('data-char');
            if (char === selectedCharLocal) card.classList.add('selected-p1');
            if (char === selectedCharRemote) card.classList.add('selected-p2');
        });

        if (selectedNameLocal) {
            const nCard = document.querySelector(`.name-card[data-name="${selectedNameLocal}"]`);
            if (nCard) nCard.classList.add('selected-p1');
        }
        if (selectedNameRemote) {
            const nCard = document.querySelector(`.name-card[data-name="${selectedNameRemote}"]`);
            if (nCard) nCard.classList.add('selected-p2');
        }
    }

    // Hide/show rules container and start button for guests
    const rulesContainer = document.getElementById('game-rules-container');
    if (gameEngine.mode === 'vs_online' && !isHost) {
        if (rulesContainer) rulesContainer.classList.add('hidden');
        if (startBtn) startBtn.classList.add('hidden');
    } else {
        if (rulesContainer) rulesContainer.classList.remove('hidden');
        if (startBtn) startBtn.classList.remove('hidden');
    }
}

/**
 * Renders the local players sidebar with add/remove controls and active player selection.
 */
function renderLocalPlayersSidebar() {
    const playersList = document.getElementById('css-players-list');
    if (!playersList) return;
    playersList.replaceChildren();

    // Controls quick ref update in CSS
    const quickRefEl = document.querySelector('.controls-quick-ref');
    if (quickRefEl) quickRefEl.style.display = 'none'; // hide in local mode, sidebar replaces it

    localPlayers.forEach((lp, idx) => {
        const isActive = (idx === localActivePlayerIndex);
        const pColor = PLAYER_COLORS[idx];
        const pNum = idx + 1;

        const row = document.createElement('div');
        row.className = 'player-slot-row local-player-slot' + (isActive ? ' player-selecting' : '');
        row.style.borderColor = isActive ? pColor : 'rgba(255,255,255,0.05)';
        row.style.boxShadow = isActive ? `0 0 10px ${pColor}55` : 'none';
        row.dataset.playerIndex = idx;

        // Left: color dot + P# label + name/char info
        const left = document.createElement('div');
        left.className = 'local-slot-left';

        const dot = document.createElement('span');
        dot.className = 'local-player-dot';
        dot.style.background = pColor;
        left.appendChild(dot);

        const info = document.createElement('div');
        info.className = 'local-slot-info';

        const pLabel = document.createElement('span');
        pLabel.className = 'local-slot-plabel';
        pLabel.textContent = `P${pNum}`;
        pLabel.style.color = pColor;
        info.appendChild(pLabel);

        const details = document.createElement('span');
        details.className = 'local-slot-details';
        const charLabel = lp.char && CHARACTERS[lp.char] ? CHARACTERS[lp.char].name : (lp.char === 'random' ? 'Aleatorio' : 'Sin elegir');
        const nameLabel = lp.name ? lp.name : '—';
        details.textContent = `${nameLabel} · ${charLabel}`;
        info.appendChild(details);

        // Gamepad indicator
        if (lp.gamepadIndex !== null && lp.gamepadIndex !== undefined) {
            const gpBadge = document.createElement('span');
            gpBadge.className = 'gamepad-badge';
            gpBadge.textContent = `🎮 ${lp.gamepadIndex + 1}`;
            info.appendChild(gpBadge);
        }

        left.appendChild(info);
        row.appendChild(left);

        // Right: Select button (if not active) + Remove button
        const right = document.createElement('div');
        right.className = 'local-slot-right';

        if (!isActive) {
            const selectBtn = document.createElement('button');
            selectBtn.className = 'local-select-btn';
            selectBtn.textContent = 'Elegir';
            selectBtn.title = `Activar selección de P${pNum}`;
            selectBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                localActivePlayerIndex = idx;
                updateCSSVisuals();
            });
            right.appendChild(selectBtn);
        } else {
            const activeLbl = document.createElement('span');
            activeLbl.className = 'local-active-label';
            activeLbl.textContent = '▶ Eligiendo';
            activeLbl.style.color = pColor;
            right.appendChild(activeLbl);
        }

        if (idx >= 2) {
            const removeBtn = document.createElement('button');
            removeBtn.className = 'local-remove-btn';
            removeBtn.textContent = '✕';
            removeBtn.title = `Quitar P${pNum}`;
            removeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                removeLocalPlayer(idx);
            });
            right.appendChild(removeBtn);
        }

        row.appendChild(right);
        playersList.appendChild(row);
    });

    // Add player button (if < 4)
    if (localPlayers.length < 4) {
        const addRow = document.createElement('div');
        addRow.className = 'local-add-player-row';
        addRow.innerHTML = `<button id="btn-add-local-player" class="local-add-btn"><span>+</span> Agregar Jugador</button>`;
        addRow.querySelector('#btn-add-local-player').addEventListener('click', () => {
            addLocalPlayer();
        });
        playersList.appendChild(addRow);
    }
}

function addLocalPlayer() {
    if (localPlayers.length >= 4) return;
    const idx = localPlayers.length;
    localPlayers.push({ char: 'balanceado', name: null, gamepadIndex: null });
    localActivePlayerIndex = idx; // Switch to new player automatically
    updateCSSVisuals();
}

function removeLocalPlayer(idx) {
    if (localPlayers.length <= 2) return;
    localPlayers.splice(idx, 1);
    if (localActivePlayerIndex >= localPlayers.length) {
        localActivePlayerIndex = localPlayers.length - 1;
    }
    updateCSSVisuals();
}

/**
 * Gamepad polling loop for CSS: auto-detects which player is pressing a button
 * and switches the active selecting player.
 */
function startCSSGamepadPolling() {
    stopCSSGamepadPolling();
    cssGamepadPollInterval = setInterval(() => {
        if (gameEngine.mode !== 'vs_local') {
            stopCSSGamepadPolling();
            return;
        }
        if (typeof detectActiveGamepadPlayer !== 'function') return;

        const slot = detectActiveGamepadPlayer();
        if (slot !== -1 && slot < localPlayers.length && slot !== localActivePlayerIndex) {
            localActivePlayerIndex = slot;
            updateCSSVisuals();
        }
        if (typeof updateGamepadPrevStates === 'function') updateGamepadPrevStates();
    }, 100);
}

function stopCSSGamepadPolling() {
    if (cssGamepadPollInterval) {
        clearInterval(cssGamepadPollInterval);
        cssGamepadPollInterval = null;
    }
}

// Called by input.js on gamepad events
function onGamepadConnected(gp) {
    // Auto-bind to the next unbound player slot if possible
    const alreadyBound = gamepadBindings.indexOf(gp.index) !== -1;
    if (!alreadyBound) {
        // Find first unbound slot
        for (let i = 0; i < 4; i++) {
            if (gamepadBindings[i] === null) {
                gamepadBindings[i] = gp.index;
                if (gameEngine.mode === 'vs_local' && i < localPlayers.length) {
                    localPlayers[i].gamepadIndex = gp.index;
                }
                showToast(`🎮 Mando ${gp.index + 1} vinculado a P${i + 1}`);
                // Refresh options panel if open
                if (!document.getElementById('menu-options').classList.contains('hidden')) {
                    renderOptionsKeys();
                }
                updateCSSVisuals();
                break;
            }
        }
    }
}

function onGamepadDisconnected(gp) {
    showToast(`🎮 Mando ${gp.index + 1} desconectado`);
    // Update localPlayers to remove gamepad ref
    localPlayers.forEach(lp => {
        if (lp.gamepadIndex === gp.index) lp.gamepadIndex = null;
    });
    if (!document.getElementById('menu-options').classList.contains('hidden')) {
        renderOptionsKeys();
    }
    updateCSSVisuals();
}

function sendCSSState() {
    if (isHost) {
        sendLobbySync();
    } else {
        if (connection && connection.open) {
            connection.send({
                type: 'css_sync',
                char: selectedCharLocal,
                customName: selectedNameLocal,
                team: selectedTeamLocal,
                ready: isReadyLocal,
                stageVote: selectedStageLocal
            });
        }
    }
}

function sendLobbySync() {
    // Exclusivity collision check: Host has priority, then Guest connections in order of registration.
    const namePool = { Alex: null, Martín: null, Víctor: null, Gabriel: null, Omar: null };

    if (selectedNameLocal) namePool[selectedNameLocal] = 'host';

    connections.forEach((conn) => {
        if (conn.selectedCustomName) {
            if (namePool[conn.selectedCustomName]) {
                conn.selectedCustomName = null; // Collision! Reset to default
            } else {
                namePool[conn.selectedCustomName] = conn.peer;
            }
        }
    });

    const players = [
        {
            name: selectedNameLocal || "Host (P1)",
            char: selectedCharLocal,
            customName: selectedNameLocal,
            team: selectedTeamLocal,
            ready: isReadyLocal
        }
    ];
    connections.forEach((conn, idx) => {
        players.push({
            name: conn.selectedCustomName || `Jugador ${idx + 2}`,
            char: conn.selectedChar || 'veloz',
            customName: conn.selectedCustomName || null,
            team: conn.selectedTeam || (idx + 2),
            ready: conn.isReady || false
        });
    });
    lobbyPlayersState = players;

    const stageVotes = { battlefield: 0, destination: 0, moving: 0, islands: 0, castle: 0, pyramid: 0, volcano: 0, zeppelin: 0, temple: 0, random: 0 };
    if (selectedStageLocal) stageVotes[selectedStageLocal]++;
    connections.forEach(conn => {
        if (conn.selectedStage) {
            stageVotes[conn.selectedStage]++;
        }
    });

    updateCSSVisuals();

    const stocksLimitVal = parseInt(document.getElementById('game-stocks-select').value) || 3;
    const timeLimitVal = parseInt(document.getElementById('game-time-select').value) || 2;

    broadcast({
        type: 'lobby_sync',
        players: players,
        stage: selectedStageLocal,
        stageVotes: stageVotes,
        mode: selectedModeLocal,
        stocksLimit: stocksLimitVal,
        timeLimit: timeLimitVal,
        teamsEnabled: teamsEnabledLocal
    });
}

function broadcast(data) {
    connections.forEach(conn => {
        if (conn && conn.open) {
            conn.send(data);
        }
    });
}

// Custom handler for game messages
function handleReceivedData(data, senderConn) {
    if (data.type === 'version_check') {
        console.log(`[DEBUG] Received version check: ${data.version}. Local: ${GAME_VERSION}`);
        if (data.version !== GAME_VERSION) {
            console.warn(`%c[VERSION MISMATCH] Remote: v${data.version} | Local: v${GAME_VERSION}. Closing connection.`, 'color: #f59e0b; font-weight: bold; font-size: 14px;');
            showToast(`⚠️ Versión incompatible (Oponente: v${data.version}, Tú: v${GAME_VERSION}). Recargando con Ctrl+Shift+R...`);
            // Delay close so the toast is visible and the mismatch message is sent
            setTimeout(() => {
                if (senderConn) {
                    try { senderConn.close(); } catch (e) { }
                }
                // Force hard reload to bust browser cache
                window.location.reload(true);
            }, 3500);
        }
        return;
    }
    if (data.type === 'assign_player') {
        guestIndex = data.playerIndex;
        document.getElementById('css-title').textContent = `Elige tu Personaje (P${guestIndex + 1})`;
    } else if (data.type === 'lobby_sync') {
        lobbyPlayersState = data.players;
        selectedStageRemote = data.stage;
        selectedStageLocal = data.stage;
        selectedModeLocal = data.mode;
        document.getElementById('game-mode-select').value = data.mode;

        // Sync rules
        teamsEnabledLocal = data.teamsEnabled || false;
        document.getElementById('game-teams-select').value = teamsEnabledLocal ? "on" : "off";
        const teamSelCont = document.getElementById('css-teams-control-container');
        if (teamSelCont) {
            teamSelCont.style.display = teamsEnabledLocal ? 'flex' : 'none';
        }

        // Toggle limits UI
        if (data.mode === 'stocks') {
            document.getElementById('stocks-limit-label').style.display = 'flex';
            document.getElementById('time-limit-label').style.display = 'none';
        } else {
            document.getElementById('stocks-limit-label').style.display = 'none';
            document.getElementById('time-limit-label').style.display = 'flex';
        }

        if (data.stocksLimit !== undefined) {
            document.getElementById('game-stocks-select').value = data.stocksLimit;
        }
        if (data.timeLimit !== undefined) {
            document.getElementById('game-time-select').value = data.timeLimit;
        }

        // Sync custom name selection in case Host reset it due to collision
        const mySlot = lobbyPlayersState[guestIndex];
        if (mySlot) {
            selectedNameLocal = mySlot.customName;
        }
        updateCSSVisuals();
    } else if (data.type === 'css_sync') {
        if (isHost && senderConn) {
            senderConn.selectedChar = data.char;
            senderConn.selectedCustomName = data.customName || null;
            senderConn.selectedTeam = data.team || 1;
            senderConn.isReady = data.ready || false;
            senderConn.selectedStage = data.stageVote || null;
            sendLobbySync();
        }
    } else if (data.type === 'lobby_full') {
        showToast("Lobby lleno (máximo 4 jugadores)");
    } else if (data.type === 'go_to_stage_select') {
        cachedPlayersConfig = data.playersConfig;
        cachedStocksLimit = data.stocksLimit;
        cachedTimeLimit = data.timeLimit;
        cachedTeamsEnabled = data.teamsEnabled;
        cachedGameMode = 'vs_online';
        selectedModeLocal = data.mode;

        document.getElementById('menu-css').classList.add('hidden');
        document.getElementById('menu-stage-select').classList.remove('hidden');
        startStageSelectionCountdown();
    } else if (data.type === 'stage_vote') {
        if (isHost && senderConn) {
            senderConn.selectedStage = data.stage;
            updateStageVotes();
        }
    } else if (data.type === 'stage_votes_sync') {
        if (data.stageVotes) {
            Object.keys(data.stageVotes).forEach(stg => {
                const badge = document.getElementById(`vote-count-${stg}`);
                if (badge) {
                    badge.textContent = `${data.stageVotes[stg]} ${data.stageVotes[stg] === 1 ? 'voto' : 'votos'}`;
                }
            });
        }
    } else if (data.type === 'spin_roulette') {
        if (countdownInterval) clearInterval(countdownInterval);
        countdownInterval = null;
        isStageSelectActive = false;
        triggerRouletteAndStartMatch(data.winningStage);
    } else if (data.type === 'css_start') {
        gameEngine.setupMatch('vs_online', data.playersConfig, data.stage, data.mode, data.stocksLimit, data.timeLimit, 'medium', data.teamsEnabled);
        overrideGameLoopForP2P();
    } else if (data.type === 'guest_inputs') {
        if (isHost && gameEngine.players[data.playerIndex]) {
            gameEngine.players[data.playerIndex].lastControlState = data.inputs;
        }
    } else if (data.type === 'host_state') {
        if (!isHost && gameEngine.running) {
            applyHostStateToGuest(data.state);
        }
    } else if (data.type === 'play_sound') {
        if (typeof originalPlaySoundFile === 'function') {
            originalPlaySoundFile(data.filePath, data.durationMs);
        } else if (typeof playSoundFile === 'function') {
            playSoundFile(data.filePath, data.durationMs);
        }
    } else if (data.type === 'stage_timer_sync') {
        countdownTimeLeft = data.timeLeft;
    } else if (data.type === 'match_end') {
        gameEngine.running = false;
        if (gameEngine.updateInterval) {
            clearInterval(gameEngine.updateInterval);
            gameEngine.updateInterval = null;
        }
        document.getElementById('game-hud').classList.add('hidden');
        const mobileControls = document.getElementById('mobile-controls');
        if (mobileControls) mobileControls.classList.add('hidden');
        const mobilePauseBtn = document.getElementById('btn-mobile-pause');
        if (mobilePauseBtn) mobilePauseBtn.classList.add('hidden');
        if (typeof releaseScreenWakeLock === 'function') releaseScreenWakeLock();
        const timerEl = document.getElementById('game-timer');
        if (timerEl) timerEl.classList.add('hidden');

        const pauseWinnerEl = document.getElementById('pause-winner');
        pauseWinnerEl.textContent = data.winner === "Empate" ? "¡EMPATE!" : `¡GANADOR: ${data.winner}!`;
        document.getElementById('pause-title').textContent = "FIN DE LA PARTIDA";
        document.getElementById('btn-pause-resume').classList.add('hidden');

        document.getElementById('menu-pause').classList.remove('hidden');

        if (typeof stopBattleMusic === 'function') {
            stopBattleMusic();
        }

        let terranovaWon = false;
        if (data.winner !== "Empate") {
            terranovaWon = gameEngine.players.some(p => data.winner.includes(p.name) && p.charData && p.charData.name === "Terranova");
        }

        if (terranovaWon && typeof playTerranovaVictoryMusic === 'function') {
            playTerranovaVictoryMusic();
        } else if (typeof playMenuMusic === 'function') {
            playMenuMusic();
        }
    } else if (data.type === 'go_to_css') {
        gameEngine.running = false;
        if (gameEngine.updateInterval) {
            clearInterval(gameEngine.updateInterval);
            gameEngine.updateInterval = null;
        }
        isReadyLocal = false;
        selectedStageLocal = null;

        const btn = document.getElementById('btn-css-ready');
        if (btn) {
            btn.textContent = "¡Listo!";
            btn.classList.remove('danger');
            btn.classList.add('primary');
        }

        if (typeof releaseScreenWakeLock === 'function') releaseScreenWakeLock();
        document.getElementById('game-hud').classList.add('hidden');
        const timerEl = document.getElementById('game-timer');
        if (timerEl) timerEl.classList.add('hidden');
        document.getElementById('menu-pause').classList.add('hidden');
        document.getElementById('menu-css').classList.remove('hidden');
        updateCSSVisuals();
    }
}

// Hook start button
document.getElementById('btn-css-start').addEventListener('click', () => {
    const stocksLimitVal = parseInt(document.getElementById('game-stocks-select').value) || 3;
    const timeLimitVal = parseInt(document.getElementById('game-time-select').value) || 2;

    if (gameEngine.mode === 'vs_online') {
        if (connections.length === 0) {
            showToast("Esperando rivales en el lobby...");
            return;
        }
        if (!isHost) {
            showToast("Esperando a que el Host inicie la pelea...");
            return;
        }

        // Build players config
        const resolvedHostChar = selectedCharLocal === 'random' ? getRandomChar() : selectedCharLocal;
        const playersConfig = [
            { id: 'p1', name: selectedNameLocal || "Host (P1)", char: resolvedHostChar, team: selectedTeamLocal }
        ];
        connections.forEach((conn, idx) => {
            const remoteChar = conn.selectedChar || 'veloz';
            const resolvedRemoteChar = remoteChar === 'random' ? getRandomChar() : remoteChar;
            playersConfig.push({
                id: `p${idx + 2}`,
                name: conn.selectedCustomName || `Jugador ${idx + 2}`,
                char: resolvedRemoteChar,
                team: conn.selectedTeam || (idx + 2)
            });
        });

        cachedPlayersConfig = playersConfig;
        cachedStocksLimit = stocksLimitVal;
        cachedTimeLimit = timeLimitVal;
        cachedTeamsEnabled = teamsEnabledLocal;
        cachedGameMode = 'vs_online';

        // Move everyone to stage select screen
        broadcast({
            type: 'go_to_stage_select',
            playersConfig: playersConfig,
            mode: selectedModeLocal,
            stocksLimit: stocksLimitVal,
            timeLimit: timeLimitVal,
            teamsEnabled: teamsEnabledLocal
        });
    } else {
        // Local game startup configuration
        const mode = gameEngine.mode; // vs_local, vs_cpu, training
        const rule = document.getElementById('game-mode-select').value;
        const diff = document.getElementById('cpu-diff-select').value;
        const stocksLimitVal2 = parseInt(document.getElementById('game-stocks-select').value) || 3;
        const timeLimitVal2 = parseInt(document.getElementById('game-time-select').value) || 2;

        let playersConfig = [];
        if (mode === 'vs_local') {
            playersConfig = localPlayers.map((lp, idx) => {
                let char = lp.char || 'balanceado';
                if (char === 'random') char = getRandomChar();
                return {
                    id: `p${idx + 1}`,
                    name: lp.name || `Jugador ${idx + 1}`,
                    char: char,
                    team: teamsEnabledLocal ? (idx + 1) : null
                };
            });
        } else if (mode === 'vs_cpu') {
            let p1 = selectedCharLocal;
            if (p1 === 'random') p1 = getRandomChar();
            let p2 = selectedCharRemote || 'veloz';
            if (p2 === 'random') p2 = getRandomChar();
            playersConfig = [
                { id: 'p1', name: selectedNameLocal || 'Jugador 1', char: p1, team: 1 },
                { id: 'p2', name: selectedNameRemote || `CPU (${diff.toUpperCase()})`, char: p2, team: teamsEnabledLocal ? 2 : null }
            ];
        } else {
            let p1 = selectedCharLocal;
            if (p1 === 'random') p1 = getRandomChar();
            let p2 = selectedCharRemote || 'veloz';
            if (p2 === 'random') p2 = getRandomChar();
            playersConfig = [
                { id: 'p1', name: selectedNameLocal || 'Jugador 1', char: p1, team: 1 },
                { id: 'p2', name: selectedNameRemote || 'CPU Dummy', char: p2, team: teamsEnabledLocal ? 2 : null }
            ];
        }

        cachedPlayersConfig = playersConfig;
        cachedStocksLimit = stocksLimitVal2;
        cachedTimeLimit = timeLimitVal2;
        cachedTeamsEnabled = teamsEnabledLocal;
        cachedGameMode = mode;
    }

    // Transition to Stage Select screen
    document.getElementById('menu-css').classList.add('hidden');
    document.getElementById('menu-stage-select').classList.remove('hidden');
    startStageSelectionCountdown();
});

function startStageSelectionCountdown() {
    isStageSelectActive = true;
    selectedStageLocal = null; // Default to no vote cast
    countdownTimeLeft = 16.7;

    // Reset selected class on all stage vote cards
    document.querySelectorAll('.stage-vote-card').forEach(c => c.classList.remove('selected'));

    updateStageVotes();

    const timerBadge = document.getElementById('stage-select-timer');
    if (timerBadge) timerBadge.textContent = countdownTimeLeft.toFixed(1);

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
        countdownTimeLeft -= 0.1;
        if (countdownTimeLeft <= 0) {
            countdownTimeLeft = 0;
            if (timerBadge) timerBadge.textContent = "0.0";
            clearInterval(countdownInterval);
            countdownInterval = null;
            isStageSelectActive = false;

            // Host or Local calculates weighted winner
            if (gameEngine.mode !== 'vs_online' || isHost) {
                const votes = { battlefield: 0, destination: 0, moving: 0, islands: 0, castle: 0, pyramid: 0, volcano: 0, zeppelin: 0, temple: 0, random: 0 };
                if (selectedStageLocal) votes[selectedStageLocal]++;
                if (gameEngine.mode === 'vs_online') {
                    connections.forEach(conn => {
                        if (conn.selectedStage) {
                            votes[conn.selectedStage]++;
                        }
                    });
                }

                const pool = [];
                Object.keys(votes).forEach(stg => {
                    for (let i = 0; i < votes[stg]; i++) {
                        pool.push(stg);
                    }
                });

                const allStagesList = ['battlefield', 'destination', 'moving', 'islands', 'castle', 'pyramid', 'volcano', 'zeppelin', 'temple'];
                let chosenStage = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : allStagesList[Math.floor(Math.random() * allStagesList.length)];
                if (chosenStage === 'random') {
                    chosenStage = allStagesList[Math.floor(Math.random() * allStagesList.length)];
                }

                if (gameEngine.mode === 'vs_online') {
                    broadcast({
                        type: 'spin_roulette',
                        winningStage: chosenStage,
                        stageVotes: votes
                    });
                }

                triggerRouletteAndStartMatch(chosenStage);
            }
        } else {
            if (timerBadge) timerBadge.textContent = countdownTimeLeft.toFixed(1);
        }
    }, 100);
}

function updateStageVotes() {
    const votes = { battlefield: 0, destination: 0, moving: 0, islands: 0, castle: 0, pyramid: 0, volcano: 0, zeppelin: 0, temple: 0, random: 0 };
    if (selectedStageLocal) votes[selectedStageLocal]++;

    if (gameEngine.mode === 'vs_online') {
        if (isHost) {
            connections.forEach(conn => {
                if (conn.selectedStage) {
                    votes[conn.selectedStage]++;
                }
            });
            broadcast({
                type: 'stage_votes_sync',
                stageVotes: votes
            });
        }
    }

    Object.keys(votes).forEach(stg => {
        const badge = document.getElementById(`vote-count-${stg}`);
        if (badge) {
            badge.textContent = `${votes[stg]} ${votes[stg] === 1 ? 'voto' : 'votos'}`;
        }
    });

    // Accelerate timer if everyone has voted
    if (gameEngine.mode !== 'vs_online' || isHost) {
        let everyoneVoted = false;
        if (gameEngine.mode === 'vs_online') {
            everyoneVoted = (selectedStageLocal !== null) && connections.every(conn => conn.selectedStage !== null);
        } else {
            everyoneVoted = (selectedStageLocal !== null);
        }

        if (everyoneVoted && countdownTimeLeft > 4.67) {
            countdownTimeLeft = 4.67;
            if (gameEngine.mode === 'vs_online' && isHost) {
                broadcast({
                    type: 'stage_timer_sync',
                    timeLeft: countdownTimeLeft
                });
            }
        }
    }
}

function runRouletteAnimation(winningStage, callback) {
    const stages = ['random', 'battlefield', 'destination', 'moving', 'islands', 'castle', 'pyramid', 'volcano', 'zeppelin', 'temple'];
    let currentIndex = 0;
    let delay = 80;
    let iterations = 0;
    const maxIterations = 20;

    function step() {
        document.querySelectorAll('.stage-vote-card').forEach(card => card.classList.remove('roulette-flash'));

        const currentStage = stages[currentIndex];
        const card = document.querySelector(`.stage-vote-card[data-stage="${currentStage}"]`);
        if (card) card.classList.add('roulette-flash');

        currentIndex = (currentIndex + 1) % stages.length;
        iterations++;

        if (iterations < maxIterations) {
            delay += 12;
            setTimeout(step, delay);
        } else {
            document.querySelectorAll('.stage-vote-card').forEach(card => {
                card.classList.remove('roulette-flash');
                card.classList.remove('selected');
                if (card.getAttribute('data-stage') === winningStage) {
                    card.classList.add('selected');
                }
            });
            playSynthSound('heavy_hit');
            setTimeout(callback, 1200);
        }
    }
    playSynthSound('shoot');
    step();
}

function triggerRouletteAndStartMatch(winningStage) {
    runRouletteAnimation(winningStage, () => {
        document.getElementById('menu-stage-select').classList.add('hidden');
        if (cachedGameMode === 'vs_online') {
            gameEngine.setupMatch('vs_online', cachedPlayersConfig, winningStage, selectedModeLocal, cachedStocksLimit, cachedTimeLimit, 'medium', cachedTeamsEnabled);
            overrideGameLoopForP2P();
        } else {
            const diff = document.getElementById('cpu-diff-select').value;
            gameEngine.setupMatch(cachedGameMode, cachedPlayersConfig, winningStage, document.getElementById('game-mode-select').value, cachedStocksLimit, cachedTimeLimit, diff, cachedTeamsEnabled);
        }
    });
}

function overrideGameLoopForP2P() {
    const originalUpdate = gameEngine.update.bind(gameEngine);
    let networkTickCount = 0;

    gameEngine.update = () => {
        if (isHost) {
            // Host computes physics
            originalUpdate();

            networkTickCount++;
            // Send computed coordinates/scores/stocks to all guests (30Hz tickrate instead of 60Hz to reduce network lag)
            if (connections.length > 0 && networkTickCount % 2 === 0) {
                broadcast({
                    type: 'host_state',
                    state: {
                        players: gameEngine.players.map(p => packPlayerState(p)),
                        ...packSchemaEntities(),
                        // Only broadcast platforms if at least one is moving to save bandwidth
                        platforms: gameEngine.platforms.some(plat => plat.moving)
                            ? gameEngine.platforms.map(plat => ({ x: plat.x, y: plat.y }))
                            : null,
                        time: gameEngine.timeRemaining
                    }
                });
            }
        } else {
            // Guest collects inputs and sends them to Host only if they changed (reduces upload lag/traffic by up to 90%)
            const inputs = gameEngine.getPlayerInputs('p1');
            const inputsChanged = !lastSentInputs ||
                inputs.left !== lastSentInputs.left ||
                inputs.right !== lastSentInputs.right ||
                inputs.up !== lastSentInputs.up ||
                inputs.down !== lastSentInputs.down ||
                inputs.jump !== lastSentInputs.jump ||
                inputs.attackA !== lastSentInputs.attackA ||
                inputs.attackB !== lastSentInputs.attackB ||
                inputs.shield !== lastSentInputs.shield ||
                inputs.grab !== lastSentInputs.grab;

            if (inputsChanged && connection && connection.open) {
                lastSentInputs = { ...inputs };
                connection.send({
                    type: 'guest_inputs',
                    playerIndex: guestIndex,
                    inputs: inputs
                });
            }

            // Update particles locally on Guest (decreases network strain by 90%)
            for (let i = gameEngine.particles.length - 1; i >= 0; i--) {
                const pt = gameEngine.particles[i];
                pt.x += pt.vx;
                pt.y += pt.vy;
                pt.vy += 0.2; // gravity effect
                pt.alpha -= 1 / Math.max(1, pt.life || 30);
                if (pt.alpha <= 0) {
                    gameEngine.particles.splice(i, 1);
                }
            }
        }
    };
}

// Schema for synchronizing dynamic entities in multiplayer mode
const DYNAMIC_ENTITIES_SCHEMA = {
    projectiles: {
        arrayName: 'projectiles',
        properties: ['x', 'y', 'w', 'h', 'type', 'vx', 'vy', 'attackerId', 'life', 'explosionRadius']
    },
    items: {
        arrayName: 'items',
        properties: ['x', 'y', 'w', 'h', 'type']
    },
    pumas: {
        arrayName: 'pumas',
        properties: ['x', 'y', 'w', 'h']
    },
    bombers: {
        arrayName: 'bombers',
        properties: ['x', 'y', 'w', 'h']
    },
    walls: {
        getSourceArray: () => gameEngine.platforms.filter(plat => plat.isWall),
        properties: ['x', 'y', 'w', 'h', 'ownerId', 'life'],
        onDeserialize: (stateArray) => {
            const nonWalls = gameEngine.platforms.filter(plat => !plat.isWall);
            const existingWalls = gameEngine.platforms.filter(plat => plat.isWall);
            const len = stateArray ? stateArray.length : 0;
            const activeWalls = [];

            for (let i = 0; i < len; i++) {
                const values = stateArray[i];
                let wObj = existingWalls[i];
                if (!wObj) {
                    wObj = { isWall: true, semi: false };
                }
                wObj.x = values[0];
                wObj.y = values[1];
                wObj.w = values[2];
                wObj.h = values[3];
                wObj.ownerId = values[4];
                wObj.life = values[5];
                activeWalls.push(wObj);
            }
            gameEngine.platforms = nonWalls.concat(activeWalls);
        }
    }
};

function packSchemaEntities() {
    const packed = {};
    for (const [key, config] of Object.entries(DYNAMIC_ENTITIES_SCHEMA)) {
        const source = config.getSourceArray ? config.getSourceArray() : gameEngine[config.arrayName];
        if (source) {
            packed[key] = source.map(item => {
                // Pack values in order of properties (Tuples instead of objects to save bandwidth)
                return config.properties.map(prop => {
                    const val = item[prop];
                    if (val === undefined) return null;
                    // Quantization: round floating numbers to 1 decimal place to save characters in JSON payload
                    return typeof val === 'number' ? Math.round(val * 10) / 10 : val;
                });
            });
        }
    }
    return packed;
}

function unpackSchemaEntities(state) {
    for (const [key, config] of Object.entries(DYNAMIC_ENTITIES_SCHEMA)) {
        const stateArray = state[key];
        if (config.onDeserialize) {
            config.onDeserialize(stateArray);
        } else if (config.arrayName) {
            const targetArray = gameEngine[config.arrayName];
            if (stateArray) {
                const len = stateArray.length;
                // Keep target array at same size as received state
                while (targetArray.length > len) {
                    targetArray.pop();
                }
                // Reuse existing objects inside the array to prevent Garbage Collection overhead
                for (let i = 0; i < len; i++) {
                    const values = stateArray[i];
                    let obj = targetArray[i];
                    if (!obj) {
                        obj = {};
                        targetArray.push(obj);
                    }
                    config.properties.forEach((prop, idx) => {
                        obj[prop] = values[idx];
                    });
                }
            } else {
                targetArray.length = 0;
            }
        }
    }
}

// Flat array mapping keys to preserve order and compress payload
const PLAYER_STATE_KEYS = [
    'x', 'y', 'vx', 'vy', 'facing', 'damage', 'stocks', 'score',
    'respawning', 'shieldActive', 'shieldStrength', 'invulnerable',
    'isGrounded', 'hitStun', 'shieldStun', 'velozCharge', 'velozDashTimer',
    'upSpecialUsed', 'velozDashUsed', 'voladorFlying', 'voladorBombCooldown',
    'heldItem', 'balanceadoCharge', 'gordoCharge', 'voladorCharge',
    'blitzcrankCharge', 'yoneSoulActive', 'yoneReturning', 'yoneBodyX',
    'yoneBodyY', 'yoneSoulTimer', 'yoneMarkedBy', 'yoneDamageAccumulated',
    'bombermanCharge', 'terranovaCharge', 'settCharge', 'settIsJumping',
    'balanceadoCooldown', 'gordoCooldown', 'blitzcrankCooldown',
    'yoneCooldown', 'bombermanCooldown', 'terranovaCooldown', 'settCooldown',
    'zonerCharge', 'zonerRechargeTimer'
];

function packPlayerState(p) {
    return PLAYER_STATE_KEYS.map(key => {
        let val = p[key];
        if (val === undefined) {
            if (key === 'heldItem' || key === 'yoneMarkedBy') val = null;
            else if (key === 'upSpecialUsed' || key === 'velozDashUsed' || key === 'voladorFlying' || key === 'yoneSoulActive' || key === 'yoneReturning' || key === 'settIsJumping') val = false;
            else val = 0;
        }
        // Quantization: round floating numbers to 1 decimal place to save characters in JSON payload
        return typeof val === 'number' ? Math.round(val * 10) / 10 : val;
    });
}

function applyHostStateToGuest(state) {
    try {
        if (!state || !state.players || gameEngine.players.length !== state.players.length) return;

        state.players.forEach((pState, idx) => {
            const localPlayer = gameEngine.players[idx];
            if (localPlayer && pState) {
                // Trigger local visual feedback and sounds on hit (damage increase)
                const pDamage = pState[5]; // Index of 'damage'
                if (pDamage > localPlayer.damage) {
                    const diff = pDamage - localPlayer.damage;
                    // Spawn local hit particles
                    for (let i = 0; i < Math.min(10, Math.floor(diff * 0.8) + 3); i++) {
                        gameEngine.particles.push({
                            x: pState[0] + (localPlayer.w || 32) / 2, // Index of 'x'
                            y: pState[1] + (localPlayer.h || 48) / 2, // Index of 'y'
                            vx: (Math.random() - 0.5) * 8,
                            vy: (Math.random() - 0.5) * 8 - 2,
                            radius: Math.random() * 4 + 2,
                            color: (localPlayer.charData && localPlayer.charData.colorAlt) || '#ffffff',
                            alpha: 1,
                            life: 30
                        });
                    }
                    playSynthSound(diff > 15 ? 'heavy_hit' : 'hit');
                }

                // Trigger local blast particles on death (stocks decrease)
                const pStocks = pState[6]; // Index of 'stocks'
                if (pStocks < localPlayer.stocks) {
                    // Use the previous position of the player (before unpack overwrites it with -9999)
                    const deathX = Math.min(V_WIDTH, Math.max(0, localPlayer.x + (localPlayer.w || 40) / 2));
                    const deathY = Math.min(V_HEIGHT, Math.max(0, localPlayer.y + (localPlayer.h || 50) / 2));
                    const deathColor = (localPlayer.charData && localPlayer.charData.color) ? localPlayer.charData.color : '#ffffff';
                    if (typeof createBlastParticles === 'function') {
                        createBlastParticles(deathX, deathY, deathColor);
                    }
                    playSynthSound('death');
                }

                unpackPlayerState(localPlayer, pState);
            }
        });

        // Play item activation sound on Guest if new ones are spawned
        if (state.pumas && state.pumas.length > gameEngine.pumas.length) {
            if (typeof playSoundFile === 'function') {
                playSoundFile('sound/efectos/puma.mp3');
            }
        }
        if (state.bombers && state.bombers.length > gameEngine.bombers.length) {
            if (typeof playSoundFile === 'function') {
                playSoundFile('sound/efectos/strike.mp3', 4000);
            }
        }

        unpackSchemaEntities(state);

        // Synchronize platform coordinates on Guest if provided by Host
        if (state.platforms) {
            state.platforms.forEach((platState, idx) => {
                if (gameEngine.platforms[idx]) {
                    gameEngine.platforms[idx].x = platState.x;
                    gameEngine.platforms[idx].y = platState.y;
                }
            });
        }

        gameEngine.timeRemaining = state.time !== undefined ? state.time : 0;
        gameEngine.updateHUD();

        // Update countdown timer on Guest
        const timerEl = document.getElementById('game-timer');
        if (timerEl) {
            if (gameEngine.matchType === 'time' && gameEngine.mode !== 'training' && gameEngine.running) {
                timerEl.classList.remove('hidden');
                const totalSeconds = Math.max(0, Math.ceil(gameEngine.timeRemaining / 60));
                const mins = Math.floor(totalSeconds / 60);
                const secs = totalSeconds % 60;
                const formattedTime = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
                if (timerEl.textContent !== formattedTime) {
                    timerEl.textContent = formattedTime;
                }
            } else {
                timerEl.classList.add('hidden');
            }
        }
    } catch (e) {
        console.error("Error in applyHostStateToGuest:", e);
    }
}

function unpackPlayerState(p, stateArray) {
    if (!Array.isArray(stateArray)) return;
    PLAYER_STATE_KEYS.forEach((key, idx) => {
        p[key] = stateArray[idx];
    });
}

// Menu Navigations
document.getElementById('btn-vs-local').addEventListener('click', () => {
    gameEngine.mode = 'vs_local';
    document.getElementById('css-title').textContent = 'Selección de Personaje (Local VS)';
    document.getElementById('cpu-diff-label').style.display = 'none';
    document.getElementById('p2-ref-container').style.display = 'none'; // sidebar replaces quick ref
    document.getElementById('menu-main').classList.add('hidden');
    document.getElementById('menu-css').classList.remove('hidden');
    // Reset local players state
    localPlayers = [
        { char: 'balanceado', name: null, gamepadIndex: gamepadBindings[0] },
        { char: 'veloz', name: null, gamepadIndex: gamepadBindings[1] }
    ];
    localActivePlayerIndex = 0;
    startCSSGamepadPolling();
    if (typeof playMenuMusic === 'function') playMenuMusic();
    updateCSSVisuals();
});

document.getElementById('btn-vs-cpu').addEventListener('click', () => {
    gameEngine.mode = 'vs_cpu';
    document.getElementById('css-title').textContent = "Selección de Personaje (vs CPU)";
    document.getElementById('cpu-diff-label').style.display = 'flex';
    document.getElementById('p2-ref-container').style.display = 'none';
    document.getElementById('menu-main').classList.add('hidden');
    document.getElementById('menu-css').classList.remove('hidden');
    if (typeof playMenuMusic === 'function') playMenuMusic();
    updateCSSVisuals();
});

document.getElementById('btn-training').addEventListener('click', () => {
    gameEngine.mode = 'training';
    document.getElementById('css-title').textContent = "Selección de Personaje (Entrenamiento)";
    document.getElementById('cpu-diff-label').style.display = 'none';
    document.getElementById('p2-ref-container').style.display = 'none';
    document.getElementById('menu-main').classList.add('hidden');
    document.getElementById('menu-css').classList.remove('hidden');
    if (typeof playMenuMusic === 'function') playMenuMusic();
    updateCSSVisuals();
});

document.getElementById('btn-vs-online').addEventListener('click', () => {
    gameEngine.mode = 'vs_online';
    document.getElementById('css-title').textContent = "Selección de Personaje (Online P2P)";
    document.getElementById('cpu-diff-label').style.display = 'none';
    document.getElementById('p2-ref-container').style.display = 'none';
    document.getElementById('menu-main').classList.add('hidden');

    // Switch to role selection and reset views
    document.getElementById('lobby-role-select').classList.remove('hidden');
    document.getElementById('lobby-host-view').classList.add('hidden');
    document.getElementById('lobby-guest-view').classList.add('hidden');

    document.getElementById('menu-lobby').classList.remove('hidden');
});

document.getElementById('btn-css-back').addEventListener('click', () => {
    document.getElementById('menu-css').classList.add('hidden');
    document.getElementById('menu-main').classList.remove('hidden');
    stopCSSGamepadPolling();
    if (gameEngine.mode === 'vs_online') {
        cleanupPeer();
    }
});

document.getElementById('btn-lobby-back').addEventListener('click', () => {
    document.getElementById('menu-lobby').classList.add('hidden');
    document.getElementById('menu-main').classList.remove('hidden');
    cleanupPeer();
});

// Options panel hooks
document.getElementById('btn-options-menu').addEventListener('click', () => {
    document.getElementById('menu-main').classList.add('hidden');
    document.getElementById('menu-options').classList.remove('hidden');
    if (typeof playMenuMusic === 'function') playMenuMusic();
    renderOptionsKeys();

    // Populate graphics mode setting
    const graphicsSel = document.getElementById('graphics-mode-select');
    if (graphicsSel) {
        let savedMode = 'auto';
        try {
            const parsed = JSON.parse(localStorage.getItem('smashturbanda_settings') || '{}');
            if (parsed.graphicsMode) savedMode = parsed.graphicsMode;
        } catch (e) {}
        graphicsSel.value = savedMode;
    }

    // Populate TURN settings
    document.getElementById('input-turn-url').value = localStorage.getItem('smashturbanda_turn_url') || '';
    document.getElementById('input-turn-username').value = localStorage.getItem('smashturbanda_turn_username') || '';
    document.getElementById('input-turn-credential').value = localStorage.getItem('smashturbanda_turn_credential') || '';
});

document.getElementById('slider-sfx').addEventListener('input', (e) => {
    sfxVolume = parseFloat(e.target.value);
    updateVolumeUI();
});

document.getElementById('slider-music').addEventListener('input', (e) => {
    musicVolume = parseFloat(e.target.value);
    if (typeof updateMenuMusicVolume === 'function') {
        updateMenuMusicVolume();
    }
});

document.getElementById('btn-options-save').addEventListener('click', () => {
    const graphicsSel = document.getElementById('graphics-mode-select');
    const selectedGraphicsMode = graphicsSel ? graphicsSel.value : 'auto';
    // Save settings to LocalStorage
    try {
        localStorage.setItem('smashturbanda_settings', JSON.stringify({
            controls: controls,
            gamepadBindings: gamepadBindings,
            masterVolume: masterVolume,
            musicVolume: musicVolume,
            sfxVolume: sfxVolume,
            graphicsMode: selectedGraphicsMode
        }));

        // Save TURN settings
        localStorage.setItem('smashturbanda_turn_url', document.getElementById('input-turn-url').value.trim());
        localStorage.setItem('smashturbanda_turn_username', document.getElementById('input-turn-username').value.trim());
        localStorage.setItem('smashturbanda_turn_credential', document.getElementById('input-turn-credential').value.trim());
    } catch (e) {
        console.warn("Could not save settings locally", e);
    }
    if (gameEngine && gameEngine.renderer25d && typeof gameEngine.renderer25d.setGraphicsMode === 'function') {
        const hadRenderer = !!gameEngine.renderer25d.renderer;
        gameEngine.renderer25d.setGraphicsMode(selectedGraphicsMode);
        if (!hadRenderer && selectedGraphicsMode !== '2d') {
            showToast('Recarga la página para activar el modo 2.5D.');
        }
    }
    document.getElementById('menu-options').classList.add('hidden');
    document.getElementById('menu-main').classList.remove('hidden');
});

// Pause / End Game buttons
document.getElementById('btn-pause-resume').addEventListener('click', () => {
    document.getElementById('menu-pause').classList.add('hidden');
    gameEngine.running = true;
    const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.innerWidth <= 900);
    const ctrlOverlay = document.getElementById('game-controls-overlay');
    if (ctrlOverlay && !isTouchDevice) ctrlOverlay.classList.remove('hidden');
    const mobilePauseBtn = document.getElementById('btn-mobile-pause');
    if (mobilePauseBtn && isTouchDevice && gameEngine.mode !== 'vs_online') mobilePauseBtn.classList.remove('hidden');
    if (typeof requestScreenWakeLock === 'function') requestScreenWakeLock();
    gameEngine.loop();
});

document.getElementById('btn-pause-exit').addEventListener('click', () => {
    document.getElementById('menu-pause').classList.add('hidden');
    document.getElementById('menu-main').classList.remove('hidden');
    const ctrlOverlay = document.getElementById('game-controls-overlay');
    if (ctrlOverlay) ctrlOverlay.classList.add('hidden');
    if (connection) {
        connection.close();
    }
    if (isHost) {
        connections.forEach(conn => {
            if (conn) conn.close();
        });
        connections = [];
    }
    if (typeof playMenuMusic === 'function') {
        playMenuMusic();
    }
});

document.getElementById('btn-pause-lobby').addEventListener('click', () => {
    if (gameEngine.mode === 'vs_online') {
        if (isHost) {
            isReadyLocal = false;
            selectedStageLocal = null;
            connections.forEach(conn => {
                conn.isReady = false;
                conn.selectedStage = null;
            });

            const btn = document.getElementById('btn-css-ready');
            if (btn) {
                btn.textContent = "¡Listo!";
                btn.classList.remove('danger');
                btn.classList.add('primary');
            }

            sendLobbySync();
            broadcast({ type: 'go_to_css' });
        } else {
            showToast("Esperando a que el Host inicie el retorno...");
            return;
        }
    } else {
        isReadyLocal = false;
        selectedStageLocal = null;

        const btn = document.getElementById('btn-css-ready');
        if (btn) {
            btn.textContent = "¡Listo!";
            btn.classList.remove('danger');
            btn.classList.add('primary');
        }
    }

    gameEngine.running = false;
    if (typeof playMenuMusic === 'function') {
        playMenuMusic();
    }
    if (gameEngine.updateInterval) {
        clearInterval(gameEngine.updateInterval);
        gameEngine.updateInterval = null;
    }
    document.getElementById('game-hud').classList.add('hidden');
    const mobileControls = document.getElementById('mobile-controls');
    if (mobileControls) mobileControls.classList.add('hidden');
    const mobilePauseBtn = document.getElementById('btn-mobile-pause');
    if (mobilePauseBtn) mobilePauseBtn.classList.add('hidden');
    if (typeof releaseScreenWakeLock === 'function') releaseScreenWakeLock();
    const timerEl = document.getElementById('game-timer');
    if (timerEl) timerEl.classList.add('hidden');
    document.getElementById('menu-pause').classList.add('hidden');
    document.getElementById('menu-css').classList.remove('hidden');
    updateCSSVisuals();
});

// Esc Key for pausing (Local vs only)
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && gameEngine.running && gameEngine.mode !== 'vs_online') {
        gameEngine.running = false;
        const ctrlOverlay = document.getElementById('game-controls-overlay');
        if (ctrlOverlay) ctrlOverlay.classList.add('hidden');
        if (typeof releaseScreenWakeLock === 'function') releaseScreenWakeLock();
        document.getElementById('pause-winner').textContent = "";
        document.getElementById('pause-title').textContent = "PAUSA";
        document.getElementById('btn-pause-resume').classList.remove('hidden');
        document.getElementById('menu-pause').classList.remove('hidden');
        const mobilePauseBtn = document.getElementById('btn-mobile-pause');
        if (mobilePauseBtn) mobilePauseBtn.classList.add('hidden');
    }
});

const mobilePauseBtnEl = document.getElementById('btn-mobile-pause');
if (mobilePauseBtnEl) {
    mobilePauseBtnEl.addEventListener('click', () => {
        if (!gameEngine.running || gameEngine.mode === 'vs_online') return;
        gameEngine.running = false;
        const ctrlOverlay = document.getElementById('game-controls-overlay');
        if (ctrlOverlay) ctrlOverlay.classList.add('hidden');
        if (typeof releaseScreenWakeLock === 'function') releaseScreenWakeLock();
        document.getElementById('pause-winner').textContent = "";
        document.getElementById('pause-title').textContent = "PAUSA";
        document.getElementById('btn-pause-resume').classList.remove('hidden');
        document.getElementById('menu-pause').classList.remove('hidden');
        mobilePauseBtnEl.classList.add('hidden');
    });
}

// Render custom keyboard settings grid
function renderOptionsKeys() {
    const PLAYER_LABELS = ['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4'];
    const PLAYER_IDS = ['p1', 'p2', 'p3', 'p4'];
    const CONTAINER_IDS = ['p1-controls-list', 'p2-controls-list', 'p3-controls-list', 'p4-controls-list'];
    const ACTION_LABELS = {
        left: 'Izquierda',
        right: 'Derecha',
        up: 'Arriba',
        down: 'Abajo',
        jump: 'Saltar',
        attackA: 'Ataque A',
        attackB: 'Especial B',
        shield: 'Escudo',
        grab: 'Agarrar / Objeto'
    };

    PLAYER_IDS.forEach((pId, playerIdx) => {
        const container = document.getElementById(CONTAINER_IDS[playerIdx]);
        if (!container) return;
        container.replaceChildren();

        // Gamepad binding row
        const gpRow = document.createElement('div');
        gpRow.className = 'key-row gamepad-binding-row';
        const gpLabel = document.createElement('span');
        gpLabel.textContent = '🎮 Mando vinculado';
        const gpValue = document.createElement('span');
        gpValue.className = 'key-value gamepad-bind-value';
        const boundGp = gamepadBindings[playerIdx];
        if (boundGp !== null && boundGp !== undefined) {
            const gamepads = typeof getConnectedGamepads === 'function' ? getConnectedGamepads() : [];
            const gp = gamepads[boundGp];
            gpValue.textContent = gp ? `Mando ${boundGp + 1}: ${gp.id.substring(0, 20)}...` : `Mando ${boundGp + 1} (desconectado)`;
            gpValue.style.color = '#10b981';
        } else {
            gpValue.textContent = 'Sin mando (teclado)';
            gpValue.style.color = '#94a3b8';
        }

        // Click to rebind: wait for any button on any gamepad
        gpValue.addEventListener('click', () => {
            gpValue.textContent = 'Presiona cualquier botón del mando...';
            gpValue.style.color = '#ffcc00';
            const pollBind = setInterval(() => {
                const gamepads = typeof getConnectedGamepads === 'function' ? getConnectedGamepads() : [];
                for (let gi = 0; gi < gamepads.length; gi++) {
                    const g = gamepads[gi];
                    if (!g || !g.connected) continue;
                    for (let bi = 0; bi < g.buttons.length; bi++) {
                        if (g.buttons[bi].pressed) {
                            clearInterval(pollBind);
                            gamepadBindings[playerIdx] = gi;
                            if (localPlayers[playerIdx]) localPlayers[playerIdx].gamepadIndex = gi;
                            renderOptionsKeys();
                            return;
                        }
                    }
                }
            }, 100);
            // Timeout after 10s
            setTimeout(() => {
                clearInterval(pollBind);
                renderOptionsKeys();
            }, 10000);
        });

        // Unbind button
        const unbindBtn = document.createElement('button');
        unbindBtn.className = 'local-remove-btn';
        unbindBtn.title = 'Desvincular mando';
        unbindBtn.textContent = '✕';
        unbindBtn.style.marginLeft = '6px';
        unbindBtn.addEventListener('click', () => {
            gamepadBindings[playerIdx] = null;
            if (localPlayers[playerIdx]) localPlayers[playerIdx].gamepadIndex = null;
            renderOptionsKeys();
        });

        const gpRight = document.createElement('div');
        gpRight.style.display = 'flex';
        gpRight.style.alignItems = 'center';
        gpRight.style.gap = '6px';
        gpRight.appendChild(gpValue);
        gpRight.appendChild(unbindBtn);

        gpRow.appendChild(gpLabel);
        gpRow.appendChild(gpRight);
        container.appendChild(gpRow);

        // Keyboard key rows
        Object.keys(controls[pId]).forEach(key => {
            const row = document.createElement('div');
            row.className = 'key-row';

            const label = document.createElement('span');
            label.textContent = ACTION_LABELS[key] || key.toUpperCase();

            const valueBox = document.createElement('span');
            valueBox.className = 'key-value';
            valueBox.textContent = controls[pId][key];

            valueBox.addEventListener('click', () => {
                valueBox.textContent = 'Presiona una tecla...';
                const listenKey = (ev) => {
                    ev.preventDefault();
                    controls[pId][key] = ev.code;
                    valueBox.textContent = ev.code;
                    updateControlsQuickRef();
                    window.removeEventListener('keydown', listenKey);
                };
                window.addEventListener('keydown', listenKey);
            });

            row.appendChild(label);
            row.appendChild(valueBox);
            container.appendChild(row);
        });
    });
}

// Floating Volume Control logic
let lastActiveVolume = masterVolume || 0.15;

function updateVolumeUI() {
    const slider = document.getElementById('volume-range-floating');
    const button = document.getElementById('btn-volume-toggle');
    if (slider) slider.value = masterVolume;

    if (button) {
        if (masterVolume === 0) {
            button.textContent = '🔇';
        } else if (masterVolume < 0.3) {
            button.textContent = '🔈';
        } else if (masterVolume < 0.7) {
            button.textContent = '🔉';
        } else {
            button.textContent = '🔊';
        }
    }
}

function initVolumeControl() {
    const slider = document.getElementById('volume-range-floating');
    const button = document.getElementById('btn-volume-toggle');

    if (slider) {
        slider.value = masterVolume;
        updateVolumeUI();
        slider.addEventListener('input', (e) => {
            masterVolume = parseFloat(e.target.value);
            if (masterVolume > 0) {
                lastActiveVolume = masterVolume;
            }
            updateVolumeUI();
            if (typeof updateMenuMusicVolume === 'function') {
                updateMenuMusicVolume();
            }

            // Save immediately
            try {
                localStorage.setItem('smashturbanda_settings', JSON.stringify({
                    controls: controls,
                    masterVolume: masterVolume,
                    musicVolume: musicVolume,
                    sfxVolume: sfxVolume
                }));
            } catch (err) { }
        });
    }

    if (button) {
        button.addEventListener('click', () => {
            initAudio();
            if (masterVolume > 0) {
                lastActiveVolume = masterVolume;
                masterVolume = 0;
            } else {
                masterVolume = lastActiveVolume;
            }
            updateVolumeUI();
            playSynthSound('shield');
            if (typeof updateMenuMusicVolume === 'function') {
                updateMenuMusicVolume();
            }

            // Save immediately
            try {
                localStorage.setItem('smashturbanda_settings', JSON.stringify({
                    controls: controls,
                    masterVolume: masterVolume,
                    musicVolume: musicVolume,
                    sfxVolume: sfxVolume
                }));
            } catch (err) { }
        });
    }
    updateVolumeUI();
}

function updateControlsQuickRef() {
    // Format keys for display
    const cleanKey = (k) => k ? k.replace('Key', '').replace('Arrow', '←/→/↑/↓ ').replace('Numpad', 'N') : '?';

    const p1KeysText = `${cleanKey(controls.p1.left)}/${cleanKey(controls.p1.right)} (Mover) | ${cleanKey(controls.p1.jump)} (Saltar) | ${cleanKey(controls.p1.attackA)} (Ataque A) | ${cleanKey(controls.p1.attackB)} (Especial B) | ${cleanKey(controls.p1.shield)} (Escudo)`;
    const p2KeysText = `${cleanKey(controls.p2.left)}/${cleanKey(controls.p2.right)} (Mover) | ${cleanKey(controls.p2.jump)} (Saltar) | ${cleanKey(controls.p2.attackA)} (Ataque A) | ${cleanKey(controls.p2.attackB)} (Especial B) | ${cleanKey(controls.p2.shield)} (Escudo)`;

    const p1El = document.getElementById('p1-ref-keys');
    const p2El = document.getElementById('p2-ref-keys');
    if (p1El) p1El.textContent = p1KeysText;
    if (p2El) p2El.textContent = p2KeysText;
}

function initLobbyUI() {
    // Choose Host (Create Room)
    document.getElementById('btn-lobby-choose-host').addEventListener('click', () => {
        document.getElementById('lobby-role-select').classList.add('hidden');
        document.getElementById('lobby-host-view').classList.remove('hidden');
        initMultiplayer();
    });

    // Choose Guest (Join Room)
    document.getElementById('btn-lobby-choose-guest').addEventListener('click', () => {
        document.getElementById('lobby-role-select').classList.add('hidden');
        document.getElementById('lobby-guest-view').classList.remove('hidden');
        initMultiplayer(false);
    });

    // Host back to selection
    document.getElementById('btn-host-back').addEventListener('click', () => {
        document.getElementById('lobby-host-view').classList.add('hidden');
        document.getElementById('lobby-role-select').classList.remove('hidden');
        cleanupPeer();
    });

    // Guest back to selection
    document.getElementById('btn-guest-back').addEventListener('click', () => {
        document.getElementById('lobby-guest-view').classList.add('hidden');
        document.getElementById('lobby-role-select').classList.remove('hidden');
        cleanupPeer();
    });

    // Copy to clipboard
    document.getElementById('btn-copy-id').addEventListener('click', () => {
        if (!myId) return;
        navigator.clipboard.writeText(myId).then(() => {
            showToast("¡Código de sala copiado!");
        }).catch(err => {
            console.error("Could not copy text: ", err);
        });
    });
}

// Initialise everything once script runs
if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => {
        initCSSListeners();
        initVolumeControl();
        updateControlsQuickRef();
        initLobbyUI();
    });
} else {
    initCSSListeners();
    initVolumeControl();
    updateControlsQuickRef();
    initLobbyUI();
}

// ==========================================
// WebRTC DEBUG SUITE
// Uses addEventListener to avoid overwriting PeerJS's internal handlers.
// ==========================================
function debugConnection(conn, label) {
    console.log(`%c[DEBUG - ${label}] Connection Object:`, 'color: #38bdf8; font-weight: bold;', conn);

    conn.on('open', () => {
        console.log(`%c[DEBUG - ${label}] Connection OPEN event fired. Peer ID: ${conn.peer}`, 'color: #4ade80; font-weight: bold;');
        if (conn.peerConnection) {
            monitorRTCPeerConnection(conn.peerConnection, label);
        } else {
            console.warn(`[DEBUG - ${label}] No peerConnection object available on open.`);
        }
    });

    conn.on('data', () => {
        // Avoid logging every 30Hz P2P packet in production/mobile browsers.
    });

    conn.on('close', () => {
        console.log(`%c[DEBUG - ${label}] Connection CLOSE event fired.`, 'color: #f87171; font-weight: bold;');
    });

    conn.on('error', (err) => {
        console.error(`%c[DEBUG - ${label}] Connection ERROR event:`, 'color: #ef4444; font-weight: bold;', err);
    });

    // Wait for PeerJS to create the underlying RTCPeerConnection before attaching monitors
    let checkInterval = setInterval(() => {
        if (conn.peerConnection) {
            clearInterval(checkInterval);
            monitorRTCPeerConnection(conn.peerConnection, label);
        }
    }, 100);
    setTimeout(() => clearInterval(checkInterval), 15000);
}

// Tracks whether an ICE restart has already been attempted per RTCPeerConnection
const iceRestartAttempted = new WeakSet();

function monitorRTCPeerConnection(pc, label) {
    console.log(`%c[DEBUG - ${label}] Monitoring RTCPeerConnection:`, 'color: #a855f7;', pc);
    console.log(`[DEBUG - ${label}] Initial States -> Connection: ${pc.connectionState}, ICE: ${pc.iceConnectionState}, Gathering: ${pc.iceGatheringState}`);

    // addEventListener preserves PeerJS's own handlers (critical for ICE candidate trickle)
    pc.addEventListener('connectionstatechange', () => {
        console.log(`[DEBUG - ${label}] RTCPeerConnection ConnectionState: ${pc.connectionState}`);
    });

    pc.addEventListener('iceconnectionstatechange', () => {
        console.log(`[DEBUG - ${label}] RTCPeerConnection ICEConnectionState: ${pc.iceConnectionState}`);

        if (pc.iceConnectionState === 'failed') {
            // Attempt one ICE restart before giving up
            if (!iceRestartAttempted.has(pc)) {
                iceRestartAttempted.add(pc);
                console.warn(`[DEBUG - ${label}] ICE failed, attempting ICE restart...`);
                showToast("Reconectando...");
                try {
                    pc.restartIce();
                } catch (e) {
                    console.error(`[DEBUG - ${label}] ICE restart error:`, e);
                }
            } else {
                console.error(`[DEBUG - ${label}] ICE Negotiation FAILED after restart attempt.`);
                showToast("No se pudo conectar. Verifica tu red e inténtalo de nuevo.");
            }
        }
    });

    pc.addEventListener('icegatheringstatechange', () => {
        console.log(`[DEBUG - ${label}] RTCPeerConnection ICEGatheringState: ${pc.iceGatheringState}`);
    });

    pc.addEventListener('signalingstatechange', () => {
        console.log(`[DEBUG - ${label}] RTCPeerConnection SignalingState: ${pc.signalingState}`);
    });

    // Monitor gathered candidates (read-only logging, does NOT interfere with PeerJS trickle)
    pc.addEventListener('icecandidate', (event) => {
        if (event.candidate) {
            console.log(`[DEBUG - ${label}] Local ICE Candidate gathered:`, event.candidate.candidate);
        } else {
            console.log(`[DEBUG - ${label}] ICE Candidate gathering complete.`);
        }
    });
}

