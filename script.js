const canvas = document.getElementById('pitch');
const ctx = canvas.getContext('2d');

const WIDTH = canvas.width; // 1200
const HEIGHT = canvas.height; // 800

const GOAL_TOP = 275;
const GOAL_BOTTOM = 525;
const GOAL_HEIGHT = GOAL_BOTTOM - GOAL_TOP;

const AREA_WIDTH = 150;
const AREA_TOP = 150;
const AREA_BOTTOM = 650;
const AREA_HEIGHT = AREA_BOTTOM - AREA_TOP;

// ---SISTEMA DE TIEMPO (CLOCK) ---
let matchTimer = 0; // Segundos virtuales
let accumulatedExtraTime = 0;
let matchPhase = 1; // 1: 1erT, 2: 2doT, 3: Fin
let isMatchPaused = false; // Pausa por descanso
let halfTimeDuration = 180; // 3 Seg reales de overlay

// Escala de tiempo: 60fps * clockSpeed = 1 tick. 
// Aprox 2.5s reales = 1 min virtual (60 ticks v). -> clockSpeed = 0.4
const CLOCK_SPEED = 0.4;

// --- SISTEMA DE DESGASTE DE TERRENO ---
const wearCanvas = document.createElement('canvas');
wearCanvas.width = WIDTH;
wearCanvas.height = HEIGHT;
const wearCtx = wearCanvas.getContext('2d', { willReadFrequently: true });
// Fondo transparente por defecto
wearCtx.clearRect(0, 0, WIDTH, HEIGHT);

// Helper para leer "cuánto daño" hay bajo una coordenada (0 a 255)
function getWearLevel(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 0; // Check por si la IA produce NaNs matemáticos

    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= WIDTH || iy >= HEIGHT) return 0;

    const pixel = wearCtx.getImageData(ix, iy, 1, 1).data;
    return pixel[3]; // Leemos el canal Alpha del marrón que pintamos
}

// --- CLIMA Y ENTORNO ---
let isRaining = false;
let rainDrops = [];

// Sombras (Dirección simulada del sol)
let sunX = WIDTH / 2;
let sunY = HEIGHT / 2;

function toggleRain() {
    isRaining = !isRaining;
    document.getElementById('btn-rain').style.backgroundColor = isRaining ? '#3377aa' : '#555';

    if (isRaining) {
        // Generar partículas iniciales de lluvia
        for (let i = 0; i < 300; i++) {
            rainDrops.push({
                x: Math.random() * WIDTH,
                y: Math.random() * HEIGHT,
                vy: 10 + Math.random() * 5,
                vx: -2 + Math.random() * 4,
                length: 15 + Math.random() * 15
            });
        }
    } else {
        rainDrops = [];
    }
}

// --- CAMARA CINEMATICA ---
let isCinematic = false;
let cameraZoom = 1.0;
let targetZoom = 1.0;
let cameraX = WIDTH / 2;
let cameraY = HEIGHT / 2;
let targetCamX = WIDTH / 2;
let targetCamY = HEIGHT / 2;
let screenShake = 0; // Duración en frames del shake

function toggleCamera() {
    isCinematic = !isCinematic;
    document.getElementById('btn-camera').style.backgroundColor = isCinematic ? '#ff9900' : '#d19a22';
}

// --- OFFSIDE SYSTEM ---
let offsideTimer = 0; // Temporizador para mostrar el mensaje de falta
let offsidePos = { x: 0, y: 0 };
let offsideTeam = null;

// --- TÁCTICAS Y MÁNAGER ---
let currentRedTactic = 'normal'; // 'normal', 'short', 'long', 'press'

let benchRed = [
    { role: 'defender', name: 'Zaguero Fresco', stamina: 100 },
    { role: 'midfielder', name: 'Medio Fresco', stamina: 100 },
    { role: 'forward', name: 'Punta Fresco', stamina: 100 }
];
let selectedSubstituteIndex = -1;

let isDrawingRoute = false;
let drawnRoute = [];

// --- INSTANT REPLAY ---
const HISTORY_MAX_FRAMES = 300; // 5 segundos a 60 fps
let gameHistory = []; // Array circular de frames
let isReplaying = false;
let replayIndex = 0;
let replaySpeed = 1; // 1: normal, 0.5: slow, -1: reverse
let isReplayPaused = false;

// --- GHOST MODE ---
let savedGhostData = null; // Guardará el array de jugada perfecta
let isGhostMode = false;
let ghostFrame = 0; // Iterador del fantasma

function captureFrame() {
    if (isTraining || isReplaying) return;

    // Armar snapshot
    const frame = {
        ball: { x: ball.x, y: ball.y },
        players: players.map(p => ({ x: p.x, y: p.y, tl: p.trail.length })) // guardamos pos simple
    };

    gameHistory.push(frame);
    if (gameHistory.length > HISTORY_MAX_FRAMES) {
        gameHistory.shift(); // Quitar el viejo
    }
}

function toggleReplay() {
    if (isTraining || gameHistory.length === 0) return;
    isReplaying = !isReplaying;

    const btnReplay = document.getElementById('btn-replay');
    const playBtn = document.getElementById('btn-replay-play');
    const slowBtn = document.getElementById('btn-replay-slow');
    const revBtn = document.getElementById('btn-replay-rev');

    if (isReplaying) {
        btnReplay.style.backgroundColor = '#5511aa';
        btnReplay.innerText = 'Cerrar Replay';
        playBtn.style.display = 'inline-block';
        slowBtn.style.display = 'inline-block';
        revBtn.style.display = 'inline-block';

        replayIndex = 0; // Empezar del frame más viejo guardado
        replaySpeed = 1;
        isReplayPaused = false;
    } else {
        btnReplay.style.backgroundColor = '#8822ff';
        btnReplay.innerText = 'Ver Repetición (300f)';
        playBtn.style.display = 'none';
        slowBtn.style.display = 'none';
        revBtn.style.display = 'none';
    }
}

function setReplaySpeed(val) {
    if (val === 1) {
        if (replaySpeed === 1) isReplayPaused = !isReplayPaused;
        else { replaySpeed = 1; isReplayPaused = false; }
    } else {
        replaySpeed = val;
        isReplayPaused = false;
    }
}

function saveGhost() {
    if (gameHistory.length > 0) {
        // Hacemos una copia profunda del array circular entero
        savedGhostData = JSON.parse(JSON.stringify(gameHistory));
        alert("¡Jugada Guardada! Presiona Activar Ghost Mode para verla repetirse la próxima vez.");
    } else {
        alert("Deja correr el juego unos segundos antes de grabar.");
    }
}

function toggleGhostMode() {
    isGhostMode = !isGhostMode;
    const btn = document.getElementById('btn-ghost-load');

    if (isGhostMode && savedGhostData) {
        btn.style.backgroundColor = '#55aa55';
        btn.innerText = 'Ghost Mode: ON';
        ghostFrame = 0;
    } else {
        btn.style.backgroundColor = '#228822';
        btn.innerText = 'Activar Ghost Mode';
        isGhostMode = false;
        if (!savedGhostData) alert("Primero Graba una Jugada Mágica con el otro botón.");
    }
}

let scoreRed = 0;
let scoreBlue = 0;

const STATE_IDLE = 'IDLE';
const STATE_CHASE = 'CHASE';
const STATE_POSSESSION = 'POSSESSION';

// Helper para encontrar la X del último defensa (ignorando arquero)
function getLastDefenderX(teammates, isRedTeam) {
    // Arbitrariamente el primer jugador en el array es nuestro "arquero/ultimo hombre libre"
    let defenders = teammates.slice(1);

    if (defenders.length === 0) return isRedTeam ? WIDTH : 0; // Fallback

    // Equipo Rojo ataca hacia la Derecha (mayor X). El último defensa azul tendrá la menor X
    if (isRedTeam) {
        let minX = WIDTH;
        for (let d of defenders) { if (d.x < minX) minX = d.x; }
        return minX;
    } else {
        // Equipo Azul ataca hacia Izquierda (menor X). El último defensa rojo tendrá mayor X
        let maxX = 0;
        for (let d of defenders) { if (d.x > maxX) maxX = d.x; }
        return maxX;
    }
}

// --- EVOLUTIONARY TRAINER ---
let isTraining = false;
let currentGen = 1;
const MAX_GEN = 50;
let currentMatch = 1;
const MATCHES_PER_GEN = 10;
let trainingTimer = 0;
const TRAINING_MATCH_DURATION = 60 * 30; // 30 segundos a 60 fps
let trainingInterval = null;

let teamDNA = {
    red: { aggressiveness: 0.5, pass_distance: 200, shoot_frequency: 0.1 },
    blue: { aggressiveness: 0.5, pass_distance: 200, shoot_frequency: 0.1 }
};

let matchWins = { red: 0, blue: 0 };

function toggleTraining() {
    isTraining = !isTraining;
    document.getElementById('btn-train').innerText = isTraining ? 'Pausar Entrenamiento' : 'Iniciar Entrenamiento (10x)';
    if (isTraining) {
        cancelAnimationFrame(normalLoopId);
        normalLoopId = null;
        updateTrainerUI();
        trainingInterval = setInterval(trainingStep, 1000 / 600); // Intento de correr 10x
    } else {
        clearInterval(trainingInterval);
        resetGame();
        normalLoopId = requestAnimationFrame(gameLoop);
    }
}

function updateTrainerUI() {
    document.getElementById('trainer-gen').innerText = currentGen;
    document.getElementById('trainer-match').innerText = currentMatch;
    document.getElementById('r-agr').innerText = teamDNA.red.aggressiveness.toFixed(2);
    document.getElementById('r-pas').innerText = teamDNA.red.pass_distance.toFixed(0);
    document.getElementById('r-tir').innerText = teamDNA.red.shoot_frequency.toFixed(2);

    document.getElementById('b-agr').innerText = teamDNA.blue.aggressiveness.toFixed(2);
    document.getElementById('b-pas').innerText = teamDNA.blue.pass_distance.toFixed(0);
    document.getElementById('b-tir').innerText = teamDNA.blue.shoot_frequency.toFixed(2);
}

function mutateDNA(dna) {
    return {
        aggressiveness: Math.max(0.1, Math.min(1.0, dna.aggressiveness + (Math.random() - 0.5) * 0.2)),
        pass_distance: Math.max(50, Math.min(500, dna.pass_distance + (Math.random() - 0.5) * 50)),
        shoot_frequency: Math.max(0.01, Math.min(0.5, dna.shoot_frequency + (Math.random() - 0.5) * 0.1))
    };
}

function processEndOfMatch() {
    if (scoreRed > scoreBlue) matchWins.red++;
    else if (scoreBlue > scoreRed) matchWins.blue++;
    else { matchWins.red += 0.5; matchWins.blue += 0.5; }

    scoreRed = 0;
    scoreBlue = 0;
    currentMatch++;

    if (currentMatch > MATCHES_PER_GEN) {
        let winnerDNA;
        if (matchWins.red > matchWins.blue) winnerDNA = { ...teamDNA.red };
        else if (matchWins.blue > matchWins.red) winnerDNA = { ...teamDNA.blue };
        else winnerDNA = Math.random() < 0.5 ? { ...teamDNA.red } : { ...teamDNA.blue };

        console.log(`Gen ${currentGen} terminada. Ganador usa: Agr ${winnerDNA.aggressiveness.toFixed(2)}, PasD: ${winnerDNA.pass_distance.toFixed(0)}, Tir: ${winnerDNA.shoot_frequency.toFixed(2)}`);

        teamDNA.red = mutateDNA(winnerDNA);
        teamDNA.blue = mutateDNA(winnerDNA);

        matchWins = { red: 0, blue: 0 };
        currentMatch = 1;
        currentGen++;

        if (currentGen > MAX_GEN) {
            console.log("¡Entrenamiento Evolutivo Completado! La IA debería dominar estrategias óptimas.");
            toggleTraining();
            return;
        }
    }

    updateTrainerUI();
    resetGame();
}

function mutateDNA(dna) {
    // Retorna una pequeña mutación aleatoria
    return {
        aggressiveness: Math.max(0.1, Math.min(1.0, dna.aggressiveness + (Math.random() - 0.5) * 0.2)),
        pass_distance: Math.max(50, Math.min(500, dna.pass_distance + (Math.random() - 0.5) * 50)),
        shoot_frequency: Math.max(0.01, Math.min(0.5, dna.shoot_frequency + (Math.random() - 0.5) * 0.1))
    };
}

function processEndOfMatch() {
    if (scoreRed > scoreBlue) matchWins.red++;
    else if (scoreBlue > scoreRed) matchWins.blue++;
    else { matchWins.red += 0.5; matchWins.blue += 0.5; } // Empate

    scoreRed = 0;
    scoreBlue = 0;
    currentMatch++;

    if (currentMatch > MATCHES_PER_GEN) {
        // Fin de Generación
        let winnerDNA;
        if (matchWins.red > matchWins.blue) winnerDNA = { ...teamDNA.red };
        else if (matchWins.blue > matchWins.red) winnerDNA = { ...teamDNA.blue };
        else winnerDNA = Math.random() < 0.5 ? { ...teamDNA.red } : { ...teamDNA.blue };

        console.log(`Gen ${currentGen} terminada. Ganador usa: Agr ${winnerDNA.aggressiveness.toFixed(2)}, PasD: ${winnerDNA.pass_distance.toFixed(0)}`);

        // Mutar nueva generación basada en el ganador
        teamDNA.red = mutateDNA(winnerDNA);
        teamDNA.blue = mutateDNA(winnerDNA);

        matchWins = { red: 0, blue: 0 };
        currentMatch = 1;
        currentGen++;

        if (currentGen > MAX_GEN) {
            console.log("¡Entrenamiento Evolutivo Completado!");
            toggleTraining();
            return;
        }
    }

    updateTrainerUI();
    resetGame();
}

// --- DATA & ANALYTICS: Heatmap y Posesión ---
const GRID_ROWS = 20;
const GRID_COLS = 20;
const CELL_WIDTH = WIDTH / GRID_COLS;
const CELL_HEIGHT = HEIGHT / GRID_ROWS;

let heatmap = Array(GRID_ROWS).fill().map(() => Array(GRID_COLS).fill(0));
let showHeatmap = false;
let maxHeatmapValue = 1; // Para normalizar colores

let framesPossessionRed = 0;
let framesPossessionBlue = 0;
let totalFrames = 0;

function toggleHeatmap() {
    showHeatmap = !showHeatmap;
    document.getElementById('btn-heatmap').style.backgroundColor = showHeatmap ? '#aa2222' : '#555';
}

function closeStats() {
    document.getElementById('stats-panel').style.display = 'none';
    resetMatchStats();
}

function resetMatchStats() {
    heatmap = Array(GRID_ROWS).fill().map(() => Array(GRID_COLS).fill(0));
    maxHeatmapValue = 1;
    framesPossessionRed = 0;
    framesPossessionBlue = 0;
    totalFrames = 0;
}

// --- GAME JUICE: AUDIO API ---
const AudioContext = window.AudioContext || window.webkitAudioContext;
const audioCtx = new AudioContext();

function playSound(type) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    const now = audioCtx.currentTime;

    if (type === 'bounce') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(400 + Math.random() * 200, now);
        osc.frequency.exponentialRampToValueAtTime(100, now + 0.1);
        gainNode.gain.setValueAtTime(0.3, now);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
        osc.start(now);
        osc.stop(now + 0.1);
    } else if (type === 'kick') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(300, now);
        osc.frequency.exponentialRampToValueAtTime(50, now + 0.15);
        gainNode.gain.setValueAtTime(0.5, now);
        gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
        osc.start(now);
        osc.stop(now + 0.15);
    } else if (type === 'goal') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(600, now);
        osc.frequency.setValueAtTime(800, now + 0.1);
        osc.frequency.setValueAtTime(1200, now + 0.2);
        gainNode.gain.setValueAtTime(0.3, now);
        gainNode.gain.linearRampToValueAtTime(0, now + 0.6);
        osc.start(now);
        osc.stop(now + 0.6);
    }
}

// --- GAME JUICE: PARTICLES ---
let particles = [];
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 8;
        this.vy = (Math.random() - 0.5) * 8;
        this.life = 1.0;
        this.color = color || '#ffffff';
        this.radius = Math.random() * 2 + 1;
    }

    update(timeScale) {
        this.x += this.vx * timeScale;
        this.y += this.vy * timeScale;
        this.life -= 0.033 * timeScale; // Muere en ~0.5s en tiempo normal (60fps)
    }

    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, this.life);
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

function spawnParticles(x, y, count = 15, color = '#ffffff') {
    for (let i = 0; i < count; i++) {
        particles.push(new Particle(x, y, color));
    }
}

// --- FORMACIONES Y ROLES DE EQUIPO (11v11) ---
const TEAM_ROLES = [
    'goalkeeper',
    'defender', 'defender', 'defender', 'defender',
    'midfielder', 'midfielder', 'midfielder', 'midfielder',
    'forward', 'forward'
];

// Formaciones globales en 1200x800
const SOCCER_FORMATIONS = {
    red: {
        offensive: [
            [50, 400], // GK
            [250, 200], [200, 350], [200, 450], [250, 600], // DEF
            [500, 250], [450, 350], [450, 450], [500, 550], // MID
            [800, 350], [800, 450] // FWD
        ],
        defensive: [
            [30, 400], // GK
            [150, 150], [150, 300], [150, 500], [150, 650], // DEF
            [350, 250], [300, 350], [300, 450], [350, 550], // MID
            [600, 350], [600, 450] // FWD
        ],
        high_press: [
            [80, 400], // GK
            [400, 200], [350, 350], [350, 450], [400, 600], // DEF
            [700, 250], [650, 350], [650, 450], [700, 550], // MID
            [1000, 350], [1000, 450] // FWD
        ]
    },
    blue: {
        offensive: [
            [1150, 400], // GK
            [950, 200], [1000, 350], [1000, 450], [950, 600], // DEF
            [700, 250], [750, 350], [750, 450], [700, 550], // MID
            [400, 350], [400, 450] // FWD
        ],
        defensive: [
            [1170, 400], // GK
            [1050, 150], [1050, 300], [1050, 500], [1050, 650], // DEF
            [850, 250], [900, 350], [900, 450], [850, 550], // MID
            [600, 350], [600, 450] // FWD
        ],
        high_press: [
            [1120, 400], // GK
            [800, 200], [850, 350], [850, 450], [800, 600], // DEF
            [500, 250], [550, 350], [550, 450], [500, 550], // MID
            [200, 350], [200, 450] // FWD
        ]
    }
};

// Renderizado inicial
function renderBench() {
    const list = document.getElementById('bench-list');
    if (!list) return;
    list.innerHTML = '';
    benchRed.forEach((sub, index) => {
        const div = document.createElement('div');
        div.className = 'bench-item' + (selectedSubstituteIndex === index ? ' selected' : '');
        div.innerHTML = `<span>${sub.name} (${sub.role.trim().charAt(0).toUpperCase()})</span> <span>⚡ ${Math.floor(sub.stamina)}</span>`;
        div.onclick = () => window.selectSubstitute(index);
        list.appendChild(div);
    });
}

window.setTactic = function (type) {
    if (currentRedTactic === type) currentRedTactic = 'normal';
    else currentRedTactic = type;

    ['short', 'long', 'press'].forEach(t => {
        const btn = document.getElementById('btn-tactic-' + t);
        if (btn) btn.classList.remove('active');
    });
    if (currentRedTactic !== 'normal') {
        const activeBtn = document.getElementById('btn-tactic-' + currentRedTactic);
        if (activeBtn) activeBtn.classList.add('active');
    }
};

window.selectSubstitute = function (index) {
    if (selectedSubstituteIndex === index) selectedSubstituteIndex = -1;
    else selectedSubstituteIndex = index;
    renderBench();
};

function updateScoreboard() {
    document.getElementById('score-red').innerText = scoreRed;
    document.getElementById('score-blue').innerText = scoreBlue;
}

class Ball {
    constructor() {
        this.radius = 5;
        this.friction = 0.98;
        this.owner = null;
        this.intendedReceiver = null; // Para el sistema de offside

        // --- 3D PHYSICS PROPERTIES ---
        this.z = 0;
        this.vz = 0;
        this.spin = 0; // -1 to 1 ( Magnus effect intensity )

        this.reset();
    }

    reset() {
        this.x = WIDTH / 2;
        this.y = HEIGHT / 2;
        this.z = 0;
        this.vz = 0;
        this.spin = 0;
        this.owner = null;
        this.intendedReceiver = null;

        const angle = Math.random() * Math.PI * 2;
        const speed = 5;
        this.vx = Math.cos(angle) * speed;
        this.vy = Math.sin(angle) * speed;
    }

    update(timeScale) {
        if (this.owner) {
            this.z = 0; // Pegada al piso si alguien la tiene
            this.vz = 0;
            this.spin = 0;

            let dx = this.owner.vx;
            let dy = this.owner.vy;
            let speed = Math.hypot(dx, dy);

            if (speed < 0.1) {
                dx = this.owner.team === 'red' ? 1 : -1;
                dy = 0;
            } else {
                dx /= speed;
                dy /= speed;
            }

            this.x = this.owner.x + dx * (this.owner.radius + this.radius + 2);
            this.y = this.owner.y + dy * (this.owner.radius + this.radius + 2);
            this.vx = this.owner.vx;
            this.vy = this.owner.vy;
            return;
        }

        // --- Z-AXIS GRAVITY & BOUNCING ---
        const GRAVITY = 0.4;
        const RESTITUTION = 0.6; // Porcentaje de energía conservada en salto Z

        this.vz -= GRAVITY * timeScale;
        this.z += this.vz * timeScale;

        if (this.z < 0) {
            this.z = 0;
            if (this.vz < -1.5) {
                // Hay bote
                this.vz = -this.vz * RESTITUTION;
                if (!isTraining) playSound('bounce');
            } else {
                // Paró de rebotar, rueda normal
                this.vz = 0;
                this.spin *= 0.95; // Pierde efecto al rodar
            }
        }

        // --- MAGNUS EFFECT ---
        // Se aplica mientras la pelota vuela y tenga "spin" lateral
        if (this.z > 0 && Math.abs(this.spin) > 0.1) {
            const currentSpeed = Math.hypot(this.vx, this.vy);
            if (currentSpeed > 2) {
                // Vector Perpendicular Unitario
                let perpX = -this.vy / currentSpeed;
                let perpY = this.vx / currentSpeed;

                // Aplicar fuerza de curva hacia la perpendicular multiplicada por el spin 
                // spin positivo dobla a la derecha, negativo a la izquierda
                let curveStrength = this.spin * 0.15 * currentSpeed * timeScale;
                this.vx += perpX * curveStrength;
                this.vy += perpY * curveStrength;
            }
        }

        this.x += this.vx * timeScale;
        this.y += this.vy * timeScale;

        // Fricción solo cuando toca el suelo (restringida visualmente para que fluya en el aire)
        if (this.z === 0) {
            let actualFriction = this.friction;
            if (isRaining) actualFriction = 0.995; // resbala más con lluvia

            const wear = getWearLevel(this.x, this.y);
            if (wear > 100) actualFriction *= 0.98; // el lodo frena

            this.vx *= Math.pow(actualFriction, timeScale);
            this.vy *= Math.pow(actualFriction, timeScale);
        } else {
            // Drag aéreo ínfimo
            this.vx *= Math.pow(0.995, timeScale);
            this.vy *= Math.pow(0.995, timeScale);
        }

        // Rebound on Pitch borders
        if (this.x - this.radius < 0) {
            if (this.y > GOAL_TOP && this.y < GOAL_BOTTOM) {
                scoreBlue++;
                if (!isTraining) {
                    playSound('goal');
                    spawnParticles(this.x, this.y, 30, '#4444ff');
                    updateScoreboard();
                    showStatsModal();
                }
                resetGame();
                return;
            } else {
                this.x = this.radius;
                // SCREEN SHAKE: Impacto de poste a gran velocidad
                if (Math.abs(this.vx) > 10 && !isTraining) screenShake = 15;
                this.vx *= -1;
                if (!isTraining) playSound('bounce');
                if (!isTraining) spawnParticles(this.x, this.y, 5);
            }
        } else if (this.x + this.radius > WIDTH) {
            if (this.y > GOAL_TOP && this.y < GOAL_BOTTOM) {
                scoreRed++;
                if (!isTraining) {
                    playSound('goal');
                    spawnParticles(this.x, this.y, 30, '#ff4444');
                    updateScoreboard();
                    showStatsModal();
                }
                resetGame();
                return;
            } else {
                this.x = WIDTH - this.radius;
                // SCREEN SHAKE: Impacto al poste derecho
                if (Math.abs(this.vx) > 10 && !isTraining) screenShake = 15;
                this.vx *= -1;
                if (!isTraining) playSound('bounce');
                if (!isTraining) spawnParticles(this.x, this.y, 5);
            }
        }

        if (Math.abs(this.vx) < 0.05) this.vx = 0;
        if (Math.abs(this.vy) < 0.05) this.vy = 0;
    }

    draw(ctx) {
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
}

class Player {
    constructor(homeX, homeY, team, color, role, skill = 0.5 + Math.random() * 0.4) {
        this.homeX = homeX;
        this.homeY = homeY;
        this.targetHomeX = homeX;
        this.targetHomeY = homeY;

        this.x = homeX;
        this.y = homeY;
        this.team = team;
        this.color = color;
        this.role = role;

        // Base stats (Scale adjusted for 11v11)
        this.speed = 4.0;
        this.radius = 8;
        this.skill = 0.8;
        this.jumping = 20; // Atributo base salto Z
        this.frameTicker = Math.floor(Math.random() * 3); // Para no solapar los updates

        // STATS MODIFIERS POR ROL
        if (this.role === 'goalkeeper') {
            this.radius = 9; // Arquero un poco mas grande (brazos)
            this.jumping = 120; // Arqueros vuelan
        } else if (this.role === 'defender') {
            this.radius = 8.5; // Defensores corpulentos
            this.speed = 3.0; // Más lentos
            this.jumping = 70; // Defensores cabecean
        } else if (this.role === 'midfielder') {
            this.skill = Math.min(1.0, this.skill * 1.2); // Más precisión
        } else if (this.role === 'forward') {
            this.radius = 7; // Más ágiles
            this.speed = 4.3; // Más rápidos (punta)
        }

        this.vx = 0;
        this.vy = 0;

        this.actionRadius = 50 + (teamDNA[team].aggressiveness * 400); // agressive = mas rango chase
        this.pass_distance = teamDNA[team].pass_distance;
        this.shoot_frequency = teamDNA[team].shoot_frequency;

        this.grabCooldown = 0;
        this.state = STATE_IDLE;

        this.isAnchored = false;
        this.isOffsideFlag = false; // Nuevo: Bandera de offside

        // GAME JUICE: Componentes Procedurales
        this.trail = [];
        this.animationTime = Math.random() * 100; // Offset asíncrono p/pies
        this.kickExtension = 0; // Distancia elástica pie de pateo
        this.kickDirection = 0; // Angulo del pie de pateo

        // GAME JUICE: Estamina
        this.stamina = 100;
        this.activeRouteTimer = 0;
        this.forcedRoute = [];
    }

    reset() {
        this.x = this.homeX;
        this.y = this.homeY;
        this.targetHomeX = this.homeX;
        this.targetHomeY = this.homeY;
        this.vx = 0;
        this.vy = 0;

        this.actionRadius = 50 + (teamDNA[this.team].aggressiveness * 400);
        this.pass_distance = teamDNA[this.team].pass_distance;
        this.shoot_frequency = teamDNA[this.team].shoot_frequency;

        this.grabCooldown = 0;
        this.state = STATE_IDLE;
        this.isAnchored = false;
        this.isOffsideFlag = false; // Resetear bandera de offside
        this.trail = [];
        this.animationTime = Math.random() * 100;
        this.kickExtension = 0;
        this.stamina = 100;
    }

    seek(target, timeScale) {
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        const distance = Math.hypot(dx, dy);

        if (distance > 0) {
            this.vx = (dx / distance) * this.speed;
            this.vy = (dy / distance) * this.speed;
            this.x += this.vx * timeScale;
            this.y += this.vy * timeScale;
        } else {
            this.vx = 0;
            this.vy = 0;
        }
    }

    update(ball, teammates, timeScale) {
        // --- OVERRIDE: RUTA DIBUJADA ---
        if (this.activeRouteTimer > 0 && this.forcedRoute && this.forcedRoute.length > 0) {
            this.activeRouteTimer -= timeScale;
            this.state = STATE_IDLE; // Cancela TODO instinto

            const target = this.forcedRoute[0];
            const dx = target.x - this.x;
            const dy = target.y - this.y;
            const dist = Math.hypot(dx, dy);

            if (dist < 10) {
                this.forcedRoute.shift(); // Punto alcanzado, va al siguiente
            } else {
                this.vx = (dx / dist) * this.speed * 1.5; // Corre rapidísimo por la táctica
                this.vy = (dy / dist) * this.speed * 1.5;
                this.x += this.vx * timeScale;
                this.y += this.vy * timeScale;
            }

            if (this.forcedRoute.length === 0 || this.activeRouteTimer <= 0) {
                this.activeRouteTimer = 0;
            }

            // Efecto visual trail prendido al seguir la ruta
            if (timeScale > 0 && Math.hypot(this.vx, this.vy) > 0.5) {
                this.trail.unshift({ x: this.x, y: this.y, alpha: 0.5 });
                if (this.trail.length > 8) this.trail.pop();
            }

            // Gastamos la estamina por hacerles correr tácticas
            this.stamina -= 0.3 * timeScale;
            if (this.stamina < 0) this.stamina = 0;

            return; // ¡ABORTA EL RESTO DE LA IA DE ESTE FRAME!
        }

        this.homeX += (this.targetHomeX - this.homeX) * 0.05 * timeScale;
        this.homeY += (this.targetHomeY - this.homeY) * 0.05 * timeScale;

        // Animation Time (Steps)
        const currentSpeed = Math.hypot(this.vx, this.vy);
        this.animationTime += currentSpeed * 0.1 * timeScale;

        // Kick Extension (Elastic return to 0)
        if (this.kickExtension > 0) {
            this.kickExtension -= 1.5 * timeScale;
            if (this.kickExtension < 0) this.kickExtension = 0;
        }

        // Gestor del Trail (Estela) y DESGASTE DE CAMPO
        if (currentSpeed > this.speed * 0.8 && timeScale > 0) {
            this.trail.unshift({ x: this.x, y: this.y, alpha: 0.5 });
            if (this.trail.length > 8) this.trail.pop();

            // Pinta mancha sutil en el canvas de terreno
            if (!isTraining) {
                wearCtx.beginPath();
                wearCtx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
                wearCtx.fillStyle = 'rgba(60, 40, 10, 0.015)'; // Marron Barro, hiper sutil
                wearCtx.fill();
            }
        } else if (this.trail.length > 0 && timeScale > 0) {
            this.trail.pop();
        }

        // Fricción por Correr en Terreno Desgastado y Estamina
        let wear = getWearLevel(this.x, this.y);
        let speedPenalty = 1.0;

        // Táctica: Presión Asfixiante corre más rápido
        if (this.team === 'red' && currentRedTactic === 'press') speedPenalty = 1.35;

        // --- ESTADO DE URGENCIA ---
        let isDesperate = false;
        if (matchPhase === 2 && matchTimer > 85 * 60) {
            if (this.team === 'red' && scoreRed < scoreBlue) isDesperate = true;
            if (this.team === 'blue' && scoreBlue < scoreRed) isDesperate = true;
        }
        if (isDesperate) {
            if (this.role === 'forward' || this.role === 'midfielder') speedPenalty = Math.max(speedPenalty, 1.25);
            this.aggressiveness = teamDNA[this.team].aggressiveness * 1.5; // Apuran a robar
        }

        if (wear > 100) speedPenalty *= 0.85; // Cuesta más arrancar en terreno malogrado

        // Fatiga Extrema
        if (this.stamina < 20) {
            speedPenalty *= 0.6; // Mitad de rapidez al quedarse sin aire
        }

        // LÓGICA DE ESTAMINA
        if ((this.state === STATE_CHASE || this.state === STATE_POSSESSION) && currentSpeed > 0.5) {
            let staminaDrain = this.role === 'forward' ? 0.20 : 0.15; // Delanteros se cansan más rápido
            if (this.team === 'red' && currentRedTactic === 'press') staminaDrain *= 2.5; // Se funden rapidísimo

            this.stamina -= staminaDrain * timeScale;
            if (this.stamina < 0) this.stamina = 0;
        } else if (this.state === STATE_IDLE || currentSpeed < 0.2) {
            let staminaRegen = this.role === 'midfielder' ? 0.10 : 0.05; // Medios recuperan más rápido
            this.stamina += staminaRegen * timeScale;
            if (this.stamina > 100) this.stamina = 100;
        }

        if (this.isAnchored) {
            this.state = STATE_IDLE;
            const dist = Math.hypot(this.homeX - this.x, this.homeY - this.y);
            if (dist > 2) {
                this.seek({ x: this.homeX, y: this.homeY }, timeScale * speedPenalty);
            } else {
                this.vx = 0;
                this.vy = 0;
            }
            return;
        }

        if (this.grabCooldown > 0) this.grabCooldown -= timeScale;

        let distToBall = Infinity;
        if (ball.owner === this) {
            this.state = STATE_POSSESSION;
            distToBall = 0;
        } else {
            distToBall = Math.hypot(ball.x - this.x, ball.y - this.y);
            if (distToBall < this.actionRadius && ball.owner?.team !== this.team) {
                this.state = STATE_CHASE;
            } else {
                this.state = STATE_IDLE;
            }
        }

        // --- LÓGICA DE ARQUERO Y URGENCIA ---
        if (this.role === 'goalkeeper' && this.state !== STATE_POSSESSION) {
            let ownGoalX = this.team === 'red' ? 0 : WIDTH;
            let targetY = ball.y;

            // Arquero Suicida al Minuto 85 perdiendo
            if (isDesperate && ball.owner === null) {
                // Si la pelota está en el área enemiga, el arquero sube al corner
                const inEnemyThird = this.team === 'red' ? ball.x > WIDTH - 300 : ball.x < 300;
                if (inEnemyThird) {
                    this.seek({ x: ball.x, y: ball.y }, timeScale * speedPenalty * 1.5); // Sube corriendo
                    return;
                }
            }

            // Restringe Y al ancho del arco para no salir a los córners
            if (targetY < GOAL_TOP) targetY = GOAL_TOP;
            if (targetY > GOAL_BOTTOM) targetY = GOAL_BOTTOM;

            // Adelantarse matemáticamente para tapar ángulo, pero sin pasar del Área Chica
            let targetX = ownGoalX === 0 ? Math.min(ball.x, AREA_WIDTH - 60) : Math.max(ball.x, WIDTH - AREA_WIDTH + 60);

            this.seek({ x: targetX, y: targetY }, timeScale * speedPenalty);
            return; // Los arqueros no hacen ni IDLE ni CHASE tradicional
        }

        // --- OPTIMIZACIÓN CPU (Distancia de Activación) ---
        if (distToBall > 400 && this.state !== STATE_POSSESSION) {
            this.frameTicker++;
            if (this.frameTicker % 3 !== 0) {
                // Skipa heurística costosa de Man-Marking, solo vuelve a Home
                const distToH = Math.hypot(this.homeX - this.x, this.homeY - this.y);
                if (distToH > 5) {
                    this.seek({ x: this.homeX, y: this.homeY }, timeScale * Math.max(0.5, speedPenalty));
                } else {
                    this.vx = 0;
                    this.vy = 0;
                }
                return;
            }
        }

        switch (this.state) {
            case STATE_POSSESSION:
                const targetX = this.team === 'red' ? WIDTH : 0;

                let bestPass = null;
                let minDistance = Infinity;
                let maxDistToGoal = 0;
                const myDistToGoal = Math.abs(this.x - targetX);

                for (const mate of teammates) {
                    if (mate === this) continue;
                    const mateDistToGoal = Math.abs(mate.x - targetX);
                    const distToMate = Math.hypot(mate.x - this.x, mate.y - this.y);

                    let maxPassDist = this.pass_distance;
                    if (this.team === 'red' && currentRedTactic === 'short') {
                        maxPassDist = 200; // Solo mira a compañeros cerca
                    }

                    // Solo da el pase si el compañero está a menos que el Pass_Distance evolutivo
                    if (mateDistToGoal < myDistToGoal - 20 && distToMate < maxPassDist) {
                        if (this.team === 'red' && currentRedTactic === 'long') {
                            // En balones largos revienta la bocha al más adelantado en lugar de al más cerca
                            const revDistToGoal = mateDistToGoal;
                            if (revDistToGoal > maxDistToGoal) {
                                maxDistToGoal = revDistToGoal;
                                bestPass = mate;
                            }
                        } else {
                            if (distToMate < minDistance) {
                                minDistance = distToMate;
                                bestPass = mate;
                            }
                        }
                    }
                }

                // Evalúa si en base a su frecuencia, se atreve a tirar de lejos o llevarla más cerca
                const distanceToGoal = Math.abs(this.x - targetX);
                const shootThreshold = 100 + (this.shoot_frequency * 200);
                let isShooting = false;

                if (distanceToGoal < shootThreshold) {
                    bestPass = null; // Forza el tiro ignorando posibles compañeros 
                    isShooting = true;
                }

                if (bestPass) {
                    // --- LÓGICA DE PASE BÁSICO ---
                    let targetPointX = bestPass.x;
                    let targetPointY = bestPass.y;

                    // Si llueve, el suelo está mojado y hay más % de error global adicional al Skill local de cada circle
                    let finalSkill = isRaining ? this.skill * 0.7 : this.skill;
                    if (this.team === 'red' && currentRedTactic === 'short') finalSkill *= 1.5; // Precisión láser corto

                    // Penalización por Fatiga (Menos de 20 de estamina = Más error)
                    if (this.stamina < 20) finalSkill *= 0.6;

                    if (Math.random() > finalSkill) {
                        const errorMargin = 150 * (1 - finalSkill);
                        targetPointX += (Math.random() - 0.5) * errorMargin;
                        targetPointY += (Math.random() - 0.5) * errorMargin;
                    }

                    const dx = targetPointX - this.x;
                    const dy = targetPointY - this.y;
                    const dist = Math.hypot(dx, dy);

                    let passVel = 12;
                    let passVz = 0; // Pase rasante base
                    let passSpin = 0;

                    if (this.team === 'red' && currentRedTactic === 'short') {
                        passVel = 8.5;
                    } else if (this.team === 'red' && currentRedTactic === 'long') {
                        passVel = 16.5;
                        passVz = 10; // Pelotazo alto
                    }

                    // Inyectar Efecto Magnus si el jugador viene corriendo en perpendicular al vector del pase (Centro o Cambio de frente)
                    const dotProduct = (this.vx * dx + this.vy * dy) / (Math.hypot(this.vx, this.vy) * dist || 1);
                    if (Math.abs(dotProduct) < 0.5) {
                        // Venía corriendo de lado respecto a donde pateó -> Le da de 3 dedos o empeine cruzado
                        passSpin = (Math.random() > 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.5);
                    }

                    ball.vx = (dx / dist) * passVel;
                    ball.vy = (dy / dist) * passVel;
                    ball.vz = passVz;
                    ball.spin = passSpin;

                    ball.x += ball.vx * 2;
                    ball.y += ball.vy * 2;

                    this.grabCooldown = 30;
                    ball.owner = null;

                    // --- OFFSIDE CHECK EN EL COMPAÑERO OBJETIVO ---
                    let enemies = this.team === 'red' ? playersBlue : playersRed;
                    let lastDefX = getLastDefenderX(enemies, this.team === 'red');

                    if (this.team === 'red' && bestPass.x > lastDefX) {
                        bestPass.isOffsideFlag = true;
                    } else if (this.team === 'blue' && bestPass.x < lastDefX) {
                        bestPass.isOffsideFlag = true;
                    } else {
                        bestPass.isOffsideFlag = false; // Pase legal
                    }
                    ball.intendedReceiver = bestPass; // El receptor "elegido" guardado en memoria

                    // Gatilla Animación Procedural Pata
                    this.kickExtension = 15;
                    this.kickDirection = Math.atan2(dy, dx);

                    playSound('kick');
                    spawnParticles(this.x, this.y, 10, this.color);

                    this.state = STATE_IDLE;
                } else if (isShooting) {
                    // --- LOGICA DE DISPARO AL ARCO ---
                    let targetPointX = targetX;
                    let targetPointY = HEIGHT / 2 + (Math.random() - 0.5) * 80; // Apunta aleatoriamente dentro del arco

                    const dx = targetPointX - this.x;
                    const dy = targetPointY - this.y;
                    const dist = Math.hypot(dx, dy);

                    let shootForce = this.role === 'forward' ? 18 : 12;

                    ball.vx = (dx / dist) * shootForce;
                    ball.vy = ((dy / dist) + (Math.random() - 0.5) * 0.2) * shootForce; // Desvio
                    ball.vz = shootForce * 0.6; // Los tiros al arco y despejes toman vuelo
                    ball.spin = (Math.random() - 0.5); // Efecto aleatorio impreso en el remate

                    ball.x += ball.vx * 2;
                    ball.y += ball.vy * 2;

                    this.grabCooldown = 30;
                    ball.owner = null;
                    ball.intendedReceiver = null;

                    this.kickExtension = 20; // Animacion mas larga
                    this.kickDirection = Math.atan2(dy, dx);

                    playSound('kick');
                    spawnParticles(this.x, this.y, 20, '#ffffff'); // Mas particulas al patear al arco
                    this.state = STATE_IDLE;

                } else {
                    // Correta con la pelota hacie el objetivo (no decide ni pase ni tiro)
                    this.seek({ x: targetX, y: HEIGHT / 2 }, timeScale * speedPenalty);
                }
                break;

            case STATE_CHASE:
                const predX = ball.x + (ball.vx * 10);
                const predY = ball.y + (ball.vy * 10);

                // --- PESOS VECTORIALES DE IA (CHASE) POR ROL ---
                let chaseX = predX; let chaseY = predY;
                if (this.role === 'defender' || this.role === 'goalkeeper') {
                    // Defensor: 60% Formación, 40% Pelota (Prioriza la línea atrás)
                    chaseX = (predX * 0.4) + (this.homeX * 0.6);
                    chaseY = (predY * 0.4) + (this.homeY * 0.6);
                } else if (this.role === 'midfielder') {
                    // Medio: 70% Pelota, 30% Formación
                    chaseX = (predX * 0.7) + (this.homeX * 0.3);
                    chaseY = (predY * 0.7) + (this.homeY * 0.3);
                }
                // Forward usa 100% predX/predY (agresividad total)

                this.seek({ x: chaseX, y: chaseY }, timeScale * speedPenalty);
                break;

            case STATE_IDLE:
                // --- LÓGICA DE MARCAJE PERSONAL ---
                let markedOpponent = null;
                const markingRadius = 150; // Radio donde el defensor "siente" a un rival

                if (this.role === 'defender' || this.role === 'midfielder') {
                    let enemies = this.team === 'red' ? playersBlue : playersRed;
                    let closestEnemyDist = Infinity;

                    for (let enemy of enemies) {
                        const distToEnemy = Math.hypot(enemy.x - this.homeX, enemy.y - this.homeY); // Cuadrante local

                        // Validar si el enemigo cruzó a nuestra área de homePosition
                        if (distToEnemy < markingRadius && distToEnemy < closestEnemyDist) {
                            closestEnemyDist = distToEnemy;
                            markedOpponent = enemy;
                        }
                    }
                }

                // SI DEBO MARCAR A ALGUIEN
                if (markedOpponent) {
                    // Nos ubicamos entre él y nuestro arco, a una distancia pegajosa de 30px
                    const ownGoalX = this.team === 'red' ? 0 : WIDTH;
                    const dx = ownGoalX - markedOpponent.x;
                    const dy = (HEIGHT / 2) - markedOpponent.y;
                    const distToGoal = Math.hypot(dx, dy);

                    let markTargetX = markedOpponent.x + (dx / distToGoal) * 30;
                    let markTargetY = markedOpponent.x + (dy / distToGoal) * 30;

                    // --- ROMPER MARCAJE POR INTERCEPCIÓN ---
                    // Si estoy marcando, pero el pase me pasa cerca, intercepto agresivamente.
                    const distMyToBall = Math.hypot(ball.x - this.x, ball.y - this.y);
                    const distEnemToBall = Math.hypot(ball.x - markedOpponent.x, ball.y - markedOpponent.y);

                    if (ball.owner === null && distMyToBall < 100 && distMyToBall < distEnemToBall) {
                        this.state = STATE_CHASE; // Rompo marcaje para intentar reventar la pelota
                    } else {
                        // Sigo marcando
                        const distToMark = Math.hypot(markTargetX - this.x, markTargetY - this.y);
                        if (distToMark > 5) {
                            this.seek({ x: markTargetX, y: markTargetY }, timeScale * Math.max(0.5, speedPenalty));
                        } else {
                            this.vx = 0;
                            this.vy = 0;
                        }
                    }
                }
                // COMPORTAMIENTO IDLE NORMAL SI NO HAY RIVALES EN LA ZONA
                else {
                    const distToHome = Math.hypot(this.homeX - this.x, this.homeY - this.y);
                    if (distToHome > 5) {
                        this.seek({ x: this.homeX, y: this.homeY }, timeScale * Math.max(0.5, speedPenalty));
                    } else {
                        this.vx = 0;
                        this.vy = 0;
                    }
                }
                break;
        }
    }

    draw(ctx) {
        // --- GAME JUICE: Sombra Dinámica Elíptica ---
        ctx.save();
        const offsetX = (this.x - sunX) * 0.05;
        const offsetY = (this.y - sunY) * 0.05;
        ctx.translate(this.x + offsetX, this.y + offsetY);
        ctx.scale(1, 0.5); // Aplanar p/ elipse
        ctx.beginPath();
        ctx.arc(0, 0, this.radius * 1.2, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.fill();
        ctx.restore();

        // Draw Trail
        for (let i = 0; i < this.trail.length; i++) {
            let t = this.trail[i];
            ctx.save();
            ctx.globalAlpha = t.alpha * (1 - i / this.trail.length);
            ctx.fillStyle = this.color;
            ctx.beginPath();
            ctx.arc(t.x, t.y, this.radius * (1 - i / this.trail.length), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        const moveSpeed = Math.hypot(this.vx, this.vy);
        const moveAngle = Math.atan2(this.vy, this.vx);

        ctx.save();
        ctx.translate(this.x, this.y);

        // Tilt Corporal: Inclinarse hacia la velocidad actual
        if (moveSpeed > 0.5) {
            const tilt = Math.min(moveSpeed * 1.5, 6);
            ctx.translate(Math.cos(moveAngle) * tilt, Math.sin(moveAngle) * tilt);
        }

        // Pies Procedurales
        const footRadius = 5;
        const bodyRadius = this.radius;
        const footDistance = bodyRadius * 0.9;

        // Pie Izquierdo
        let fL_X = Math.cos(moveAngle - Math.PI / 2) * footDistance;
        let fL_Y = Math.sin(moveAngle - Math.PI / 2) * footDistance;
        // Pie Derecho
        let fR_X = Math.cos(moveAngle + Math.PI / 2) * footDistance;
        let fR_Y = Math.sin(moveAngle + Math.PI / 2) * footDistance;

        // Oscilación Running
        if (moveSpeed > 0.2) {
            const runCycleL = Math.sin(this.animationTime);
            const runCycleR = Math.sin(this.animationTime + Math.PI);
            fL_X += Math.cos(moveAngle) * runCycleL * 6;
            fL_Y += Math.sin(moveAngle) * runCycleL * 6;
            fR_X += Math.cos(moveAngle) * runCycleR * 6;
            fR_Y += Math.sin(moveAngle) * runCycleR * 6;
        }

        // Extensión Pata Pateadora
        if (this.kickExtension > 0) {
            const kX = Math.cos(this.kickDirection) * this.kickExtension;
            const kY = Math.sin(this.kickDirection) * this.kickExtension;
            // Se usa el pie derecho como pateador principal por defecto
            fR_X += kX;
            fR_Y += kY;
        }

        // Dibujo Pies
        ctx.fillStyle = this.team === 'red' ? '#aa1111' : '#1111aa';
        ctx.beginPath(); ctx.arc(fL_X, fL_Y, footRadius, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(fR_X, fR_Y, footRadius, 0, Math.PI * 2); ctx.fill();

        // Cuerpo Principal
        ctx.beginPath();
        ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = this.color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.restore(); // Termina transformacion de Body & Pies

        if (ball.owner === this) {
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.radius + 3, 0, Math.PI * 2);
            ctx.strokeStyle = '#ffff00';
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        // DIBUJO DE ESTAMINA
        const barWidth = this.radius * 2;
        const barHeight = 4;
        const barX = this.x - this.radius;
        const barY = this.y + this.radius + 6;

        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(barX, barY, barWidth, barHeight);

        // De Verde a Rojo según estamina
        let r = this.stamina < 50 ? 255 : Math.floor(255 - (this.stamina - 50) * 5.1);
        let g = this.stamina > 50 ? 255 : Math.floor((this.stamina * 5.1));

        ctx.fillStyle = `rgb(${r}, ${g}, 0)`;
        ctx.fillRect(barX, barY, barWidth * (this.stamina / 100), barHeight);

        if (this.isAnchored) {
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.radius - 8, 0, Math.PI * 2);
            ctx.fillStyle = '#000000';
            ctx.fill();
        }
    }
}

const ball = new Ball();

const initialRed = SOCCER_FORMATIONS.red.defensive;
const playersRed = initialRed.map((pos, i) => new Player(pos[0], pos[1], 'red', '#ff4444', TEAM_ROLES[i]));

const initialBlue = SOCCER_FORMATIONS.blue.defensive;
const playersBlue = initialBlue.map((pos, i) => new Player(pos[0], pos[1], 'blue', '#4444ff', TEAM_ROLES[i]));

const players = [...playersRed, ...playersBlue];

window.setFormation = function (team, type) {
    const pList = team === 'red' ? playersRed : playersBlue;
    const form = SOCCER_FORMATIONS[team][type];
    for (let i = 0; i < pList.length; i++) {
        pList[i].targetHomeX = form[i][0];
        pList[i].targetHomeY = form[i][1];
        pList[i].isAnchored = false;
    }
};

function formatTime(seconds) {
    let m = Math.floor(seconds / 60);
    let s = Math.floor(seconds % 60);

    // Limits
    let extraStr = "";
    if (matchPhase === 1 && m >= 45) { m = 45; s = 0; extraStr = ` +${Math.floor((seconds - 45 * 60) / 60)}`; }
    if (matchPhase === 2 && m >= 90) { m = 90; s = 0; extraStr = ` +${Math.floor((seconds - 90 * 60) / 60)}`; }

    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}${extraStr}`;
}

function resetGame() {
    ball.reset();
    players.forEach(p => p.reset());
    particles = [];

    // Reiniciar reloj a menos que estemos en medio del partido
    matchTimer = 0;
    accumulatedExtraTime = 0;
    matchPhase = 1;
    isMatchPaused = false;
    document.getElementById('match-message').style.display = 'none';
}

let draggedPlayer = null;
let isDragging = false;

canvas.addEventListener('mousedown', (e) => {
    // Activar audio
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    // --- Dibujar Ruta (Shift) ---
    if (e.shiftKey) {
        isDrawingRoute = true;
        drawnRoute = [{ x: mouseX, y: mouseY }];
        return;
    }

    // --- Lógica Sustitución ---
    if (selectedSubstituteIndex !== -1) {
        // Encontrar un jugador rojo cliqueado
        for (let i = 0; i < playersRed.length; i++) {
            const p = playersRed[i];
            const dist = Math.hypot(p.x - mouseX, p.y - mouseY);
            if (dist <= p.radius) {
                // Hacer el cambio
                const sub = benchRed[selectedSubstituteIndex];

                // Mover titular cansado al banco
                benchRed[selectedSubstituteIndex] = {
                    role: p.role,
                    name: 'Cansado (' + Math.floor(p.stamina) + '%)',
                    stamina: p.stamina
                };

                // Entra suplente creando nueva instancia
                const newPlayer = new Player(p.homeX, p.homeY, 'red', '#ff4444', sub.role);
                newPlayer.x = p.x;
                newPlayer.y = p.y;
                newPlayer.targetHomeX = p.targetHomeX;
                newPlayer.targetHomeY = p.targetHomeY;
                newPlayer.stamina = sub.stamina;

                playersRed[i] = newPlayer;

                const globalIndex = players.indexOf(p);
                if (globalIndex !== -1) players[globalIndex] = newPlayer;

                selectedSubstituteIndex = -1; // Limpiar selección
                renderBench(); // Dibujar benchHTML de nuevo

                spawnParticles(newPlayer.x, newPlayer.y, 25, '#00ff00');
                if (!isTraining) playSound('bounce');
                return;
            }
        }
    }

    for (const p of players) {
        const dist = Math.hypot(p.x - mouseX, p.y - mouseY);
        if (dist <= p.radius) {
            draggedPlayer = p;
            isDragging = true;
            p.isAnchored = true;

            if (ball.owner === p) {
                ball.owner = null;
                p.grabCooldown = 30;
            }
            return;
        }
    }

    if (ball.owner) {
        const dx = mouseX - ball.owner.x;
        const dy = mouseY - ball.owner.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 0) {
            ball.vx = (dx / dist) * 20;
            ball.vy = (dy / dist) * 20;
            ball.x += ball.vx * 2;
            ball.y += ball.vy * 2;
        }

        playSound('kick');
        spawnParticles(ball.x, ball.y, 15, ball.owner.color);

        ball.owner.grabCooldown = 30;
        ball.owner = null;
    }
});

canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (isDrawingRoute) {
        drawnRoute.push({ x: mx, y: my });
        return;
    }

    if (isDragging && draggedPlayer) {
        draggedPlayer.x = mx;
        draggedPlayer.y = my;
        draggedPlayer.targetHomeX = draggedPlayer.x;
        draggedPlayer.targetHomeY = draggedPlayer.y;
        draggedPlayer.homeX = draggedPlayer.x;
        draggedPlayer.homeY = draggedPlayer.y;
    }
});

canvas.addEventListener('mouseup', () => {
    if (isDrawingRoute) {
        isDrawingRoute = false;
        if (drawnRoute.length > 0) {
            let closest = null;
            let minDist = Infinity;
            const startP = drawnRoute[0];
            for (let p of playersRed) {
                const d = Math.hypot(p.x - startP.x, p.y - startP.y);
                if (d < minDist) {
                    minDist = d;
                    closest = p;
                }
            }
            if (closest && minDist < 150) {
                closest.forcedRoute = [...drawnRoute];
                closest.activeRouteTimer = 180; // 3 Segundos de dictadura táctica a 60fps
            }
        }
        drawnRoute = [];
    }

    if (isDragging) {
        isDragging = false;
        draggedPlayer = null;
    }
});

canvas.addEventListener('mouseleave', () => {
    if (isDragging) {
        isDragging = false;
        draggedPlayer = null;
    }
});

function checkCollisions() {
    for (let i = 0; i < players.length; i++) {
        for (let j = i + 1; j < players.length; j++) {
            const p1 = players[i];
            const p2 = players[j];
            const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);

            if (dist < p1.radius + p2.radius) {
                const overlap = (p1.radius + p2.radius) - dist;
                const nx = (p2.x - p1.x) / dist;
                const ny = (p2.y - p1.y) / dist;

                if (!p1.isAnchored && !p2.isAnchored) {
                    p1.x -= (nx * overlap) / 2;
                    p1.y -= (ny * overlap) / 2;
                    p2.x += (nx * overlap) / 2;
                    p2.y += (ny * overlap) / 2;
                } else if (!p1.isAnchored && p2.isAnchored) {
                    p1.x -= nx * overlap;
                    p1.y -= ny * overlap;
                } else if (p1.isAnchored && !p2.isAnchored) {
                    p2.x += nx * overlap;
                    p2.y += ny * overlap;
                }

                if (p1.team !== p2.team) {
                    if (ball.owner === p1) {
                        ball.owner = null;
                        p1.grabCooldown = 30;
                        ball.vx = nx * 8;
                        ball.vy = ny * 8;
                        if (!isTraining) playSound('bounce');
                        if (!isTraining) spawnParticles(ball.x, ball.y, 8, '#ffffff');
                    } else if (ball.owner === p2) {
                        ball.owner = null;
                        p2.grabCooldown = 30;
                        ball.vx = -nx * 8;
                        ball.vy = -ny * 8;
                        if (!isTraining) playSound('bounce');
                        if (!isTraining) spawnParticles(ball.x, ball.y, 8, '#ffffff');
                    }
                }
            }
        }

        const p = players[i];
        if (ball.owner === null && p.grabCooldown <= 0 && !p.isAnchored) {

            // Si la pelota vuela muy alto, pasa de largo (Jumping mechanic)
            if (ball.z > p.jumping) continue;

            const dist = Math.hypot(ball.x - p.x, ball.y - p.y);
            if (dist < p.radius + ball.radius) {
                // OFFSIDE PENALIZATION EXECUTION
                if (ball.intendedReceiver === p && p.isOffsideFlag) {
                    offsideTimer = 90; // 1.5s the game stops to show UI
                    offsidePos.x = p.x;
                    offsidePos.y = p.y;
                    offsideTeam = p.team;
                    accumulatedExtraTime += 15; // +15s por infraccion

                    // Detener toda la inercia
                    ball.vx = 0; ball.vy = 0;
                    ball.owner = null;
                    players.forEach(pl => { pl.vx = 0; pl.vy = 0; pl.state = STATE_IDLE; });

                    if (!isTraining) playSound('bounce'); // Silbato placeholder
                    p.isOffsideFlag = false; // Reset
                    ball.intendedReceiver = null;
                    return; // Interrumpe checkCollisions
                }

                ball.owner = p;
                ball.intendedReceiver = null; // Reiniciar
                p.isOffsideFlag = false;
            }
        }
    }
}

function drawPitch() {
    // Draw Pitch Layer
    ctx.clearRect(0, 0, WIDTH, HEIGHT);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(WIDTH / 2, 0);
    ctx.lineTo(WIDTH / 2, HEIGHT);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(WIDTH / 2, HEIGHT / 2, 70, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeRect(0, AREA_TOP, AREA_WIDTH, AREA_HEIGHT);
    ctx.strokeRect(WIDTH - AREA_WIDTH, AREA_TOP, AREA_WIDTH, AREA_HEIGHT);

    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = 4;

    ctx.beginPath();
    ctx.moveTo(0, GOAL_TOP);
    ctx.lineTo(0, GOAL_BOTTOM);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(WIDTH, GOAL_TOP);
    ctx.lineTo(WIDTH, GOAL_BOTTOM);
    ctx.stroke();

    // RENDER: Overlay Capa de Desgaste Oculta
    ctx.drawImage(wearCanvas, 0, 0);

    // RENDER: Ruta Táctica Activa (Shift + Drag)
    if (drawnRoute.length > 1) {
        ctx.beginPath();
        ctx.moveTo(drawnRoute[0].x, drawnRoute[0].y);
        for (let i = 1; i < drawnRoute.length; i++) {
            ctx.lineTo(drawnRoute[i].x, drawnRoute[i].y);
        }
        ctx.strokeStyle = 'rgba(0, 255, 0, 0.5)';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.stroke();
    }

    // RENDER: Rutas asignadas a jugadores (Fade out effect)
    playersRed.forEach(p => {
        if (p.activeRouteTimer > 0 && p.forcedRoute && p.forcedRoute.length > 1) {
            ctx.beginPath();
            ctx.moveTo(p.forcedRoute[0].x, p.forcedRoute[0].y);
            for (let i = 1; i < p.forcedRoute.length; i++) {
                ctx.lineTo(p.forcedRoute[i].x, p.forcedRoute[i].y);
            }
            ctx.strokeStyle = `rgba(0, 255, 0, ${p.activeRouteTimer / 360})`;
            ctx.lineWidth = 3;
            ctx.stroke();
        }
    });

    // GAME JUICE: Clima Oscurecimiento
    if (isRaining && !isReplaying) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.15)'; // Cielo nublado
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
}

function drawHeatmap() {
    if (!showHeatmap) return;

    // Dibujar celdas semitransparentes del heatmap
    const cellW = CELL_WIDTH;
    const cellH = CELL_HEIGHT;

    for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
            const val = heatmap[r][c];
            if (val > 0) {
                // Cálculo de intensidad térmica (de 0 a 1)
                const intensity = Math.min(val / maxHeatmapValue, 1.0);

                // Mezcla HSL: de 120 (verde) a 0 (rojo) 
                const hue = (1.0 - intensity) * 120;

                ctx.fillStyle = `hsla(${hue}, 100%, 50%, 0.4)`;
                ctx.fillRect(c * cellW, r * cellH, cellW, cellH);
            }
        }
    }
}

function updateHeatmapData() {
    const col = Math.floor(ball.x / CELL_WIDTH);
    const row = Math.floor(ball.y / CELL_HEIGHT);

    if (col >= 0 && col < GRID_COLS && row >= 0 && row < GRID_ROWS) {
        heatmap[row][col]++;
        if (heatmap[row][col] > maxHeatmapValue) {
            maxHeatmapValue = heatmap[row][col];
        }
    }
}

function updatePossessionStats() {
    totalFrames++;
    let closestRed = Infinity;
    let closestBlue = Infinity;

    for (let p of playersRed) {
        const d = Math.hypot(p.x - ball.x, p.y - ball.y);
        if (d < closestRed) closestRed = d;
    }

    for (let p of playersBlue) {
        const d = Math.hypot(p.x - ball.x, p.y - ball.y);
        if (d < closestBlue) closestBlue = d;
    }

    if (closestRed < closestBlue) {
        framesPossessionRed++;
    } else if (closestBlue < closestRed) {
        framesPossessionBlue++;
    }
}

function showStatsModal() {
    const possRedPct = totalFrames > 0 ? ((framesPossessionRed / totalFrames) * 100).toFixed(1) : 0;
    const possBluePct = totalFrames > 0 ? ((framesPossessionBlue / totalFrames) * 100).toFixed(1) : 0;

    document.getElementById('stat-score').innerText = `${scoreRed} - ${scoreBlue}`;
    document.getElementById('stat-poss-red').innerText = possRedPct;
    document.getElementById('stat-poss-blue').innerText = possBluePct;

    document.getElementById('stats-panel').style.display = 'block';
}

function singleGameStep(timeScale) {
    updateHeatmapData();
    updatePossessionStats();

    players.forEach(player => {
        const teammates = player.team === 'red' ? playersRed : playersBlue;
        player.update(ball, teammates, timeScale);
    });

    checkCollisions();
    ball.update(timeScale);

    if (!isTraining) {
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.update(timeScale);
            if (p.life <= 0) particles.splice(i, 1);
        }

        // Actualizar LLuvia
        if (isRaining) {
            for (let r of rainDrops) {
                r.x += r.vx * timeScale;
                r.y += r.vy * timeScale;
                // Loop
                if (r.y > HEIGHT) {
                    r.y = -10;
                    r.x = Math.random() * WIDTH;
                }
            }
        }
    }

    captureFrame(); // MEMORIA DE REPLAY
}

function trainingStep() {
    // Ultra-Fast-forward 10x loop visual
    for (let f = 0; f < 10; f++) {
        singleGameStep(1.0);
        trainingTimer++;
        if (trainingTimer > TRAINING_MATCH_DURATION) {
            trainingTimer = 0;
            processEndOfMatch();
            return;
        }
    }
}

let normalLoopId = null;

function gameLoop() {
    if (isTraining) return; // Freeze graphic interface when training 

    let timeScale = 1.0;
    const isNearLeftGoal = ball.x < 30 && ball.y > GOAL_TOP - 20 && ball.y < GOAL_BOTTOM + 20;
    const isNearRightGoal = ball.x > WIDTH - 30 && ball.y > GOAL_TOP - 20 && ball.y < GOAL_BOTTOM + 20;

    const isModalOpen = document.getElementById('stats-panel').style.display === 'block';

    // ACTUALIZAR RELOJ UI
    document.getElementById('match-clock').innerText = formatTime(matchTimer);

    // SISTEMA DE ENTRETIEMPO Y FIN DE JUEGO
    if (matchPhase === 1 && matchTimer >= (45 * 60) + accumulatedExtraTime) {
        matchPhase = 2;
        isMatchPaused = true;
        halfTimeDuration = 300; // 5 Segundos
        accumulatedExtraTime = 0;

        const msgDiv = document.getElementById('match-message');
        msgDiv.innerText = "HALF TIME";
        msgDiv.style.display = 'block';

        // Swap Sides and Curar Estamina
        players.forEach(p => {
            p.targetHomeX = WIDTH - p.homeX; // Invertir cancha
            p.stamina = Math.min(100, p.stamina + 20); // Recuperan 20%
        });

    } else if (matchPhase === 2 && matchTimer >= (90 * 60) + accumulatedExtraTime) {
        matchPhase = 3;
        isMatchPaused = true;

        const msgDiv = document.getElementById('match-message');
        msgDiv.innerText = "FULL TIME";
        msgDiv.style.display = 'block';

        setTimeout(showStatsModal, 3000); // Muestra estadisticas finales
        return; // Detener loop
    }

    if (isMatchPaused) {
        // Ejecutar pausa
        halfTimeDuration--;
        if (halfTimeDuration <= 0 && matchPhase !== 3) {
            isMatchPaused = false;
            document.getElementById('match-message').style.display = 'none';
            // Saque de medio
            ball.x = WIDTH / 2; ball.y = HEIGHT / 2;
            ball.vx = 0; ball.vy = 0;
        }

        // Se sigue renderizando pero sin update lógico
        drawPitch();
        players.forEach(p => p.draw(ctx));
        ball.draw(ctx);
        drawHeatmap();
        updateScoreboard();

        normalLoopId = requestAnimationFrame(gameLoop);
        return;
    }

    // INSTANT REPLAY MODE
    if (isReplaying && gameHistory.length > 0) {
        drawPitch();

        // Render Frame Historico
        let frame = gameHistory[Math.floor(replayIndex)];

        // Draw Ball ghost
        ctx.beginPath();
        ctx.arc(frame.ball.x, frame.ball.y, ball.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#ff0000'; // Borde rojo por el replay
        ctx.lineWidth = 2;
        ctx.stroke();

        // Draw Player Ghosts
        for (let i = 0; i < frame.players.length; i++) {
            let pData = frame.players[i];
            let color = i < playersRed.length ? '#ff4444' : '#4444ff';
            ctx.beginPath();
            ctx.arc(pData.x, pData.y, players[0].radius, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
        }

        // GUI Overlay TV
        ctx.fillStyle = 'red';
        ctx.font = '20px Arial';
        ctx.fillText('• REC', 20, 30);
        ctx.fillStyle = 'white';
        let speedText = isReplayPaused ? 'PAUSE' : (replaySpeed === 1 ? 'PLAY' : (replaySpeed > 0 ? 'SLOW' : 'REV'));
        ctx.fillText(speedText, 20, 60);

        if (!isReplayPaused) {
            replayIndex += replaySpeed;
            if (replayIndex >= gameHistory.length) replayIndex = 0; // Loop forwards
            if (replayIndex < 0) replayIndex = gameHistory.length - 1; // Loop backwards
        }

        normalLoopId = requestAnimationFrame(gameLoop);
        return;
    }

    // INTERRUPCION POR OFFSIDE (SI EL CRONOMETRO ESTA ACTIVO SE CONGELA LA SIMULACION)
    if (offsideTimer > 0) {
        offsideTimer--;
        timeScale = 0; // Freeze mechanics globally

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = 'rgba(255, 0, 0, 0.4)';
        ctx.fillRect(0, 0, WIDTH, HEIGHT);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 60px Impact';
        ctx.textAlign = 'center';
        ctx.fillText('OFFSIDE / FUERA DE JUEGO', WIDTH / 2, HEIGHT / 2);

        ctx.font = '20px Arial';
        ctx.fillText(`Infracción por ${offsideTeam === 'red' ? 'Equipo Rojo' : 'Equipo Azul'}`, WIDTH / 2, HEIGHT / 2 + 30);

        // Finalizo Offside > Entregar Pelota a Rivales
        if (offsideTimer === 0) {
            let penalReceiver = offsideTeam === 'red' ? playersBlue[playersBlue.length - 1] : playersRed[playersRed.length - 1];
            ball.x = offsidePos.x;
            ball.y = offsidePos.y;
            ball.owner = penalReceiver;
        }

        normalLoopId = requestAnimationFrame(gameLoop);
        return;
    } // -- FIN DEL ESTADO DE STOP DEL JUEGO

    if (!isModalOpen && !isMatchPaused) {
        if (isNearLeftGoal || isNearRightGoal) {
            timeScale = 0.3;
        }

        // --- TICK DEL RELOJ ---
        matchTimer += CLOCK_SPEED * timeScale;

        singleGameStep(timeScale);
    }

    // --- LÓGICA DE CAMERA Y RENDERING ---
    // Limpiamos el canvas general (fondo real) antes de dibujar el transform
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();

    if (isCinematic) {
        // Encontrar Jugador más cercano a la pelota
        let nearestPlayer = players[0];
        let minDist = Infinity;
        for (let p of players) {
            let d = Math.hypot(p.x - ball.x, p.y - ball.y);
            if (d < minDist) { minDist = d; nearestPlayer = p; }
        }

        // Punto de Interés = Promedio ponderado pelota/jugador cercano
        const poiX = (ball.x * 2 + nearestPlayer.x) / 3;
        const poiY = (ball.y * 2 + nearestPlayer.y) / 3;

        // Cerca del área hace más Zoom (1.5x), Medio campo se aleja (1.0x)
        let distCenter = Math.abs((WIDTH / 2) - poiX);
        if (distCenter > 150) targetZoom = 1.35;
        else targetZoom = 1.05;

        targetCamX = poiX;
        targetCamY = poiY;

        // Lerp suavizado para seguir a la acción
        cameraX += (targetCamX - cameraX) * 0.05;
        cameraY += (targetCamY - cameraY) * 0.05;
        cameraZoom += (targetZoom - cameraZoom) * 0.05;

        // Screen Shake
        let shakeOffsetX = 0; let shakeOffsetY = 0;
        if (screenShake > 0) {
            shakeOffsetX = (Math.random() - 0.5) * screenShake * 1.5;
            shakeOffsetY = (Math.random() - 0.5) * screenShake * 1.5;
            screenShake--;
        }

        ctx.translate(canvas.width / 2 + shakeOffsetX, canvas.height / 2 + shakeOffsetY);
        ctx.scale(cameraZoom, cameraZoom);
        ctx.translate(-cameraX, -cameraY);
    }

    drawPitch();
    drawHeatmap();

    // RENDER: Ghost Mode Layer (Siempre atrás de los jugadores reales)
    if (isGhostMode && savedGhostData && !isTraining) {
        let frame = savedGhostData[Math.floor(ghostFrame)];
        if (frame) {
            ctx.save();
            ctx.globalAlpha = 0.3; // Fantasmas translúcidos

            // Draw Ghost Ball
            ctx.beginPath();
            ctx.arc(frame.ball.x, frame.ball.y, ball.radius, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();

            // Draw Ghost Players
            for (let i = 0; i < frame.players.length; i++) {
                let pData = frame.players[i];
                let color = i < playersRed.length ? '#ff8888' : '#8888ff';
                ctx.beginPath();
                ctx.arc(pData.x, pData.y, players[0].radius, 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
            }

            ctx.restore();

            ghostFrame += timeScale;
            if (ghostFrame >= savedGhostData.length) ghostFrame = 0; // Loop infinito
        }
    }

    players.forEach(player => player.draw(ctx));
    ball.draw(ctx);

    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.draw(ctx);
    }

    // Dibujo de LLuvia Capa Frontal
    if (isRaining && !isTraining) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let r of rainDrops) {
            ctx.moveTo(r.x, r.y);
            ctx.lineTo(r.x + r.vx, r.y + r.length);
        }
        ctx.stroke();
    }

    // Detección de impacto rápido en el poste para el Shake
    if (ball.lastHitPost) {
        screenShake = 10; // Un shake más fuerte
        ball.lastHitPost = false; // Resetear
    }

    ctx.restore(); // Termina matriz cámara dinámica

    normalLoopId = requestAnimationFrame(gameLoop);
}

// Initial Call
updateTrainerUI();
normalLoopId = requestAnimationFrame(gameLoop);
