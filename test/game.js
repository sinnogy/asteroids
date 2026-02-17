const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = 800;
canvas.height = 600;

// --- Constants ---
const TURN_SPEED = 5;        // degrees per frame (at 60fps)
const THRUST = 0.1;
const FRICTION = 0.99;
const MAX_SPEED = 6;
const BULLET_SPEED = 8;
const BULLET_LIFE = 50;      // frames
const MAX_BULLETS = 4;
const SHIP_SIZE = 15;
const INVULN_TIME = 3000;    // ms
const EXTRA_LIFE_SCORE = 10000;

const ASTEROID_SIZES = {
    large:  { radius: 40, speed: 1,   score: 20  },
    medium: { radius: 20, speed: 1.5, score: 50  },
    small:  { radius: 10, speed: 2,   score: 100 },
};

// --- Audio ---
let audioCtx;
function initAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
}

function playShoot() {
    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = 'square';
    osc.frequency.setValueAtTime(900, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(200, audioCtx.currentTime + 0.1);
    gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.1);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.1);
}

function playExplosion(size) {
    initAudio();
    const duration = size === 'large' ? 0.4 : size === 'medium' ? 0.25 : 0.15;
    const bufferSize = audioCtx.sampleRate * duration;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(size === 'large' ? 400 : size === 'medium' ? 600 : 900, audioCtx.currentTime);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    source.start();
}

function playThrust() {
    initAudio();
    const bufferSize = audioCtx.sampleRate * 0.05;
    const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.3;
    }
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    const gain = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 200;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioCtx.destination);
    gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
    source.start();
}

function playExtraLife() {
    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = 'square';
    osc.frequency.setValueAtTime(400, audioCtx.currentTime);
    osc.frequency.setValueAtTime(500, audioCtx.currentTime + 0.1);
    osc.frequency.setValueAtTime(600, audioCtx.currentTime + 0.2);
    osc.frequency.setValueAtTime(800, audioCtx.currentTime + 0.3);
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.4);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.4);
}

function playDeath() {
    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(300, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(30, audioCtx.currentTime + 0.8);
    gain.gain.setValueAtTime(0.2, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.8);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.8);
}

let thrustTimer = 0;

// --- State ---
let ship, bullets, asteroids, particles;
let score, lives, extraLifeThreshold, wave;
let gameState; // 'title' | 'playing' | 'gameover' | 'respawning'
let invulnStart;
let keys = {};
let lastTime;

// --- Input ---
document.addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'Enter') {
        if (gameState === 'title' || gameState === 'gameover') startGame();
    }
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') e.preventDefault();
});
document.addEventListener('keyup', e => { keys[e.code] = false; });

// --- Helpers ---
function rand(min, max) { return Math.random() * (max - min) + min; }
function deg2rad(d) { return d * Math.PI / 180; }
function wrap(obj) {
    if (obj.x < -obj.radius) obj.x = canvas.width + obj.radius;
    if (obj.x > canvas.width + obj.radius) obj.x = -obj.radius;
    if (obj.y < -obj.radius) obj.y = canvas.height + obj.radius;
    if (obj.y > canvas.height + obj.radius) obj.y = -obj.radius;
}
function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

// --- Ship ---
function createShip() {
    return {
        x: canvas.width / 2,
        y: canvas.height / 2,
        angle: -90,
        vx: 0,
        vy: 0,
        radius: SHIP_SIZE,
        thrusting: false,
    };
}

function updateShip(dt) {
    if (gameState !== 'playing' && gameState !== 'respawning') return;

    if (keys['ArrowLeft'] || keys['KeyA'])  ship.angle -= TURN_SPEED * dt;
    if (keys['ArrowRight'] || keys['KeyD']) ship.angle += TURN_SPEED * dt;

    ship.thrusting = keys['ArrowUp'] || keys['KeyW'];
    if (ship.thrusting) {
        thrustTimer += dt;
        if (thrustTimer >= 3) { playThrust(); thrustTimer = 0; }
        const rad = deg2rad(ship.angle);
        ship.vx += Math.cos(rad) * THRUST * dt;
        ship.vy += Math.sin(rad) * THRUST * dt;
        const speed = Math.hypot(ship.vx, ship.vy);
        if (speed > MAX_SPEED) {
            ship.vx = (ship.vx / speed) * MAX_SPEED;
            ship.vy = (ship.vy / speed) * MAX_SPEED;
        }
    } else {
        thrustTimer = 0;
    }

    ship.vx *= Math.pow(FRICTION, dt);
    ship.vy *= Math.pow(FRICTION, dt);
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    wrap(ship);

    // Hyperspace
    if (keys['ArrowDown'] || keys['KeyS']) {
        keys['ArrowDown'] = false;
        keys['KeyS'] = false;
        ship.x = rand(50, canvas.width - 50);
        ship.y = rand(50, canvas.height - 50);
        ship.vx = 0;
        ship.vy = 0;
    }

    // Shoot
    if (keys['Space']) {
        keys['Space'] = false;
        if (bullets.length < MAX_BULLETS) {
            playShoot();
            const rad = deg2rad(ship.angle);
            bullets.push({
                x: ship.x + Math.cos(rad) * SHIP_SIZE,
                y: ship.y + Math.sin(rad) * SHIP_SIZE,
                vx: Math.cos(rad) * BULLET_SPEED + ship.vx * 0.3,
                vy: Math.sin(rad) * BULLET_SPEED + ship.vy * 0.3,
                life: BULLET_LIFE,
                radius: 2,
            });
        }
    }
}

function drawShip() {
    if (gameState !== 'playing' && gameState !== 'respawning') return;

    // Invulnerability blink
    const invuln = isInvulnerable();
    if (invuln && Math.floor(Date.now() / 100) % 2 === 0) return;

    const rad = deg2rad(ship.angle);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    // Nose
    ctx.moveTo(ship.x + cos * SHIP_SIZE, ship.y + sin * SHIP_SIZE);
    // Left
    ctx.lineTo(
        ship.x + Math.cos(rad + 2.4) * SHIP_SIZE,
        ship.y + Math.sin(rad + 2.4) * SHIP_SIZE
    );
    // Rear center notch
    ctx.lineTo(
        ship.x - cos * SHIP_SIZE * 0.4,
        ship.y - sin * SHIP_SIZE * 0.4
    );
    // Right
    ctx.lineTo(
        ship.x + Math.cos(rad - 2.4) * SHIP_SIZE,
        ship.y + Math.sin(rad - 2.4) * SHIP_SIZE
    );
    ctx.closePath();
    ctx.stroke();

    // Thrust flame
    if (ship.thrusting && Math.random() > 0.3) {
        ctx.beginPath();
        ctx.moveTo(
            ship.x + Math.cos(rad + 2.6) * SHIP_SIZE * 0.6,
            ship.y + Math.sin(rad + 2.6) * SHIP_SIZE * 0.6
        );
        ctx.lineTo(
            ship.x - cos * SHIP_SIZE * (0.8 + Math.random() * 0.5),
            ship.y - sin * SHIP_SIZE * (0.8 + Math.random() * 0.5)
        );
        ctx.lineTo(
            ship.x + Math.cos(rad - 2.6) * SHIP_SIZE * 0.6,
            ship.y + Math.sin(rad - 2.6) * SHIP_SIZE * 0.6
        );
        ctx.stroke();
    }
}

function isInvulnerable() {
    return Date.now() - invulnStart < INVULN_TIME;
}

// --- Asteroids ---
function createAsteroid(x, y, size) {
    const cfg = ASTEROID_SIZES[size];
    const angle = rand(0, Math.PI * 2);
    const speed = cfg.speed * rand(0.5, 1.5);
    // Create irregular polygon shape
    const verts = [];
    const numVerts = Math.floor(rand(8, 12));
    for (let i = 0; i < numVerts; i++) {
        const a = (i / numVerts) * Math.PI * 2;
        const r = cfg.radius * rand(0.7, 1.0);
        verts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    return {
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: cfg.radius,
        size,
        verts,
        rotAngle: 0,
        rotSpeed: rand(-0.02, 0.02),
    };
}

function spawnWave() {
    const count = 4 + wave;
    for (let i = 0; i < count; i++) {
        let x, y;
        // Spawn at edges, away from ship
        if (Math.random() < 0.5) {
            x = Math.random() < 0.5 ? 0 : canvas.width;
            y = rand(0, canvas.height);
        } else {
            x = rand(0, canvas.width);
            y = Math.random() < 0.5 ? 0 : canvas.height;
        }
        asteroids.push(createAsteroid(x, y, 'large'));
    }
}

function updateAsteroids(dt) {
    for (const a of asteroids) {
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.rotAngle += a.rotSpeed * dt;
        wrap(a);
    }
}

function drawAsteroid(a) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.2;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rotAngle);
    ctx.beginPath();
    ctx.moveTo(a.verts[0].x, a.verts[0].y);
    for (let i = 1; i < a.verts.length; i++) {
        ctx.lineTo(a.verts[i].x, a.verts[i].y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
}

// --- Bullets ---
function updateBullets(dt) {
    for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        wrap(b);
        if (b.life <= 0) bullets.splice(i, 1);
    }
}

function drawBullet(b) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 2, 0, Math.PI * 2);
    ctx.fill();
}

// --- Particles (explosion) ---
function spawnExplosion(x, y, count) {
    for (let i = 0; i < count; i++) {
        const angle = rand(0, Math.PI * 2);
        const speed = rand(1, 4);
        particles.push({
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: rand(15, 35),
            radius: 1,
        });
    }
}

function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) particles.splice(i, 1);
    }
}

function drawParticle(p) {
    const alpha = Math.max(0, p.life / 35);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
}

// --- Collision ---
function checkCollisions() {
    // Bullets vs Asteroids
    for (let i = bullets.length - 1; i >= 0; i--) {
        for (let j = asteroids.length - 1; j >= 0; j--) {
            if (dist(bullets[i], asteroids[j]) < asteroids[j].radius) {
                const a = asteroids[j];
                score += ASTEROID_SIZES[a.size].score;
                // Check extra life
                if (score >= extraLifeThreshold) {
                    lives++;
                    extraLifeThreshold += EXTRA_LIFE_SCORE;
                    playExtraLife();
                }
                playExplosion(a.size);
                spawnExplosion(a.x, a.y, a.size === 'large' ? 15 : a.size === 'medium' ? 10 : 6);
                // Split asteroid
                if (a.size === 'large') {
                    asteroids.push(createAsteroid(a.x, a.y, 'medium'));
                    asteroids.push(createAsteroid(a.x, a.y, 'medium'));
                } else if (a.size === 'medium') {
                    asteroids.push(createAsteroid(a.x, a.y, 'small'));
                    asteroids.push(createAsteroid(a.x, a.y, 'small'));
                }
                asteroids.splice(j, 1);
                bullets.splice(i, 1);
                break;
            }
        }
    }

    // Ship vs Asteroids
    if (gameState === 'playing' && !isInvulnerable()) {
        for (let j = asteroids.length - 1; j >= 0; j--) {
            if (dist(ship, asteroids[j]) < ship.radius + asteroids[j].radius * 0.7) {
                // Ship destroyed
                playDeath();
                spawnExplosion(ship.x, ship.y, 20);
                lives--;
                if (lives <= 0) {
                    gameState = 'gameover';
                } else {
                    gameState = 'respawning';
                    invulnStart = Date.now();
                    ship.x = canvas.width / 2;
                    ship.y = canvas.height / 2;
                    ship.vx = 0;
                    ship.vy = 0;
                    ship.angle = -90;
                    setTimeout(() => {
                        if (gameState === 'respawning') gameState = 'playing';
                    }, 100);
                }
                break;
            }
        }
    }

    // Next wave
    if (asteroids.length === 0 && gameState === 'playing') {
        wave++;
        spawnWave();
    }
}

// --- HUD ---
function drawHUD() {
    // Score
    ctx.fillStyle = '#fff';
    ctx.font = '24px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(score.toString().padStart(6, '0'), 20, 35);

    // Lives (small ship icons)
    for (let i = 0; i < lives; i++) {
        const lx = canvas.width - 30 - i * 25;
        const ly = 30;
        const s = 8;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(lx, ly - s);
        ctx.lineTo(lx - s * 0.6, ly + s * 0.6);
        ctx.lineTo(lx, ly + s * 0.2);
        ctx.lineTo(lx + s * 0.6, ly + s * 0.6);
        ctx.closePath();
        ctx.stroke();
    }
}

function drawTitle() {
    ctx.fillStyle = '#fff';
    ctx.font = '48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ASTEROIDS', canvas.width / 2, canvas.height / 2 - 40);
    ctx.font = '18px monospace';
    ctx.fillText('Press ENTER to Start', canvas.width / 2, canvas.height / 2 + 20);
}

function drawGameOver() {
    ctx.fillStyle = '#fff';
    ctx.font = '48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GAME OVER', canvas.width / 2, canvas.height / 2 - 40);
    ctx.font = '24px monospace';
    ctx.fillText(`Score: ${score}`, canvas.width / 2, canvas.height / 2 + 10);
    ctx.font = '18px monospace';
    ctx.fillText('Press ENTER to Restart', canvas.width / 2, canvas.height / 2 + 50);
}

// --- Game Init ---
function startGame() {
    ship = createShip();
    bullets = [];
    asteroids = [];
    particles = [];
    score = 0;
    lives = 3;
    extraLifeThreshold = EXTRA_LIFE_SCORE;
    wave = 0;
    gameState = 'playing';
    invulnStart = Date.now();
    spawnWave();
}

// --- Main Loop ---
function gameLoop(time) {
    if (!lastTime) lastTime = time;
    const elapsed = time - lastTime;
    lastTime = time;
    // Delta time normalized to 60fps
    const dt = Math.min(elapsed / (1000 / 60), 3);

    // Clear
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (gameState === 'title') {
        drawTitle();
        // Animate background asteroids
        updateAsteroids(dt);
        for (const a of asteroids) drawAsteroid(a);
    } else if (gameState === 'playing' || gameState === 'respawning') {
        updateShip(dt);
        updateBullets(dt);
        updateAsteroids(dt);
        updateParticles(dt);
        checkCollisions();
        for (const a of asteroids) drawAsteroid(a);
        for (const b of bullets) drawBullet(b);
        for (const p of particles) drawParticle(p);
        drawShip();
        drawHUD();
    } else if (gameState === 'gameover') {
        updateAsteroids(dt);
        updateParticles(dt);
        for (const a of asteroids) drawAsteroid(a);
        for (const p of particles) drawParticle(p);
        drawHUD();
        drawGameOver();
    }

    requestAnimationFrame(gameLoop);
}

// Start with title screen and some background asteroids
gameState = 'title';
asteroids = [];
bullets = [];
particles = [];
for (let i = 0; i < 6; i++) {
    asteroids.push(createAsteroid(rand(0, canvas.width), rand(0, canvas.height), 'large'));
}
requestAnimationFrame(gameLoop);
