/* ============================================================
   LuminOS – script.js
   Supabase Realtime + REST LED Control Dashboard
   ============================================================ */

// ─── SUPABASE CONFIG ─────────────────────────────────────────
const SUPABASE_URL = 'https://xohdouvqyupwuivlefox.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhvaGRvdXZxeXVwd3VpdmxlZm94Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQyMjI5MTUsImV4cCI6MjA4OTc5ODkxNX0.ot6ZusBC2aKwIKfcF4RTG6tQiZNLS_bOBEaT6ItG3DM'; // ← replace

const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_KEY);

// ─── STATE ───────────────────────────────────────────────────
const state = {
  ledOn:      false,
  blinkSpeed: 0,
  writing:    false,
  // Stats
  toggles:    0,
  dbWrites:   0,
  ledOnSince: null,
};

// ─── DOM REFS ────────────────────────────────────────────────
const $  = id => document.getElementById(id);
const powerBtn    = $('powerBtn');
const powerRing   = $('powerRing');
const ringFill    = $('ringFill');
const powerState  = $('powerState');
const powerSub    = $('powerSub');
const ledDot      = $('ledDot');
const statusDot   = $('statusDot');
const statusLabel = $('statusLabel');
const statusPill  = $('statusPill');
const bgGlow      = $('bgGlow');
const speedSlider = $('speedSlider');
const speedValue  = $('speedValue');
const logList     = $('logList');
const waveCanvas  = $('waveCanvas');
const clockEl     = $('clockDisplay');

// Stats
const statToggles = $('statToggles');
const statUptime  = $('statUptime');
const statUpdates = $('statUpdates');
const statPing    = $('statPing');

// ─── CLOCK ───────────────────────────────────────────────────
function updateClock() {
  const now = new Date();
  clockEl.textContent = now.toTimeString().slice(0, 8);
}
setInterval(updateClock, 1000);
updateClock();

// ─── LOGGING ─────────────────────────────────────────────────
function addLog(msg, type = 'system') {
  const li = document.createElement('li');
  li.className = `log-entry log-${type}`;
  const time = new Date().toTimeString().slice(0, 8);
  li.innerHTML = `<span class="mono log-time">${time}</span> ${msg}`;
  logList.prepend(li);
  // Keep max 30 entries
  while (logList.children.length > 30) logList.removeChild(logList.lastChild);
}

// ─── STATUS ──────────────────────────────────────────────────
function setStatus(label, type = 'idle') {
  statusLabel.textContent = label;
  statusDot.className = 'status-dot';
  if (type === 'connected') statusDot.classList.add('connected');
  if (type === 'error')     statusDot.classList.add('error');
}

// ─── WAVEFORM CANVAS ─────────────────────────────────────────
const ctx = waveCanvas.getContext('2d');
let wavePhase = 0;
let animFrame;

function drawWave() {
  const W = waveCanvas.offsetWidth * devicePixelRatio || 320;
  const H = waveCanvas.offsetHeight * devicePixelRatio || 60;
  waveCanvas.width  = W;
  waveCanvas.height = H;
  ctx.clearRect(0, 0, W, H);

  const speed = state.blinkSpeed;
  const on    = state.ledOn;

  if (!on || speed === 0) {
    // Flat solid line when on solid, flat dim when off
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.strokeStyle = on ? 'rgba(245,197,24,0.5)' : 'rgba(255,255,255,0.07)';
    ctx.lineWidth = on ? 2 : 1;
    ctx.stroke();
    return;
  }

  // Square wave matching blink speed
  const freq    = speed / 10; // 0.1 – 1
  const period  = W / (freq * 6 + 1);
  const amp     = H * 0.3;
  const midY    = H / 2;

  ctx.beginPath();
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0,   'rgba(245,197,24,0.1)');
  grad.addColorStop(0.5, 'rgba(245,197,24,0.9)');
  grad.addColorStop(1,   'rgba(245,197,24,0.1)');

  let x = 0;
  let phase = wavePhase % (period);
  while (x < W) {
    const half = period / 2;
    const inHigh = ((x + phase) % period) < half;
    const y = inHigh ? midY - amp : midY + amp;
    if (x === 0) ctx.moveTo(x, y);
    else         ctx.lineTo(x, y);
    x += 1;
  }

  ctx.strokeStyle = grad;
  ctx.lineWidth = 2;
  ctx.shadowColor = 'rgba(245,197,24,0.4)';
  ctx.shadowBlur = 6;
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function animateWave() {
  const speed = state.blinkSpeed;
  if (state.ledOn && speed > 0) wavePhase += speed * 0.8;
  drawWave();
  animFrame = requestAnimationFrame(animateWave);
}
animateWave();

// ─── LED DOT ANIMATION ───────────────────────────────────────
function updateLedDot() {
  ledDot.className = 'led-dot';
  if (!state.ledOn) return;
  if (state.blinkSpeed === 0) {
    ledDot.classList.add('on');
  } else {
    const ms = Math.round(1000 - (state.blinkSpeed - 1) * (900 / 9));
    ledDot.style.setProperty('--blink-speed', ms + 'ms');
    ledDot.classList.add('on', 'blink');
  }
}

// ─── SPEED LABEL ─────────────────────────────────────────────
function speedLabel(v) {
  if (v === 0)  return 'SOLID';
  if (v <= 2)   return `SLOW ×${v}`;
  if (v <= 5)   return `MED ×${v}`;
  if (v <= 8)   return `FAST ×${v}`;
  return `RAPID ×${v}`;
}

// ─── PRESET BUTTONS ──────────────────────────────────────────
document.querySelectorAll('.preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const v = parseInt(btn.dataset.speed, 10);
    speedSlider.value = v;
    syncSpeedUI(v);
    sendUpdate({ blink_speed: v });
  });
});

function syncSpeedUI(v) {
  speedValue.textContent = speedLabel(v);
  state.blinkSpeed = v;

  // Update slider fill background
  const pct = (v / 10) * 100;
  speedSlider.style.background =
    `linear-gradient(to right, var(--yellow) ${pct}%, var(--surface-2) ${pct}%)`;

  // Highlight active preset
  document.querySelectorAll('.preset-btn').forEach(b => {
    b.classList.toggle('active', parseInt(b.dataset.speed, 10) === v);
  });

  updateLedDot();
  drawWave();
}

speedSlider.addEventListener('input', () => {
  const v = parseInt(speedSlider.value, 10);
  syncSpeedUI(v);
});
speedSlider.addEventListener('change', () => {
  sendUpdate({ blink_speed: parseInt(speedSlider.value, 10) });
});

// ─── POWER BUTTON ────────────────────────────────────────────
powerBtn.addEventListener('click', () => {
  if (state.writing) return;
  const newOn = !state.ledOn;
  sendUpdate({ led_on: newOn });
});

function applyPowerUI(on) {
  state.ledOn = on;

  powerBtn.classList.toggle('on', on);
  ringFill.classList.toggle('on', on);
  powerState.textContent = on ? 'ON' : 'OFF';
  powerState.classList.toggle('on', on);
  powerSub.textContent = on ? 'LED is active' : 'Click to activate';
  bgGlow.classList.toggle('led-on', on);
  updateLedDot();

  if (on && !state.ledOnSince) state.ledOnSince = Date.now();
  if (!on) state.ledOnSince = null;
}

// ─── SUPABASE WRITE ──────────────────────────────────────────
async function sendUpdate(patch) {
  state.writing = true;
  const t0 = Date.now();

  try {
    const { error } = await db
      .from('led_control')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', 1);

    const ping = Date.now() - t0;
    statPing.textContent = ping + 'ms';

    if (error) throw error;

    state.dbWrites++;
    statUpdates.textContent = state.dbWrites;

    // Optimistic UI
    if ('led_on' in patch) {
      state.toggles++;
      statToggles.textContent = state.toggles;
      applyPowerUI(patch.led_on);
      addLog(`LED turned ${patch.led_on ? 'ON' : 'OFF'}`, patch.led_on ? 'on' : 'off');
    }
    if ('blink_speed' in patch) {
      addLog(`Speed set → ${speedLabel(patch.blink_speed)}`, 'speed');
    }

  } catch (err) {
    console.error(err);
    addLog('Write failed: ' + err.message, 'error');
    setStatus('Write error', 'error');
  } finally {
    state.writing = false;
  }
}

// ─── REALTIME SUBSCRIPTION ───────────────────────────────────
function subscribeRealtime() {
  db.channel('led_control_changes')
    .on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'led_control', filter: 'id=eq.1' },
      payload => {
        const row = payload.new;
        if (row.led_on !== state.ledOn)        applyPowerUI(row.led_on);
        if (row.blink_speed !== state.blinkSpeed) {
          speedSlider.value = row.blink_speed;
          syncSpeedUI(row.blink_speed);
        }
      }
    )
    .subscribe(status => {
      if (status === 'SUBSCRIBED') {
        setStatus('Connected · Realtime', 'connected');
        addLog('Realtime channel subscribed', 'system');
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
        setStatus('Realtime disconnected', 'error');
      }
    });
}

// ─── INITIAL FETCH ───────────────────────────────────────────
async function init() {
  setStatus('Connecting…');
  addLog('Initialising LuminOS…', 'system');

  try {
    const { data, error } = await db
      .from('led_control')
      .select('*')
      .eq('id', 1)
      .single();

    if (error) throw error;

    applyPowerUI(data.led_on);
    speedSlider.value = data.blink_speed;
    syncSpeedUI(data.blink_speed);

    addLog('State loaded from Supabase', 'system');
    subscribeRealtime();

  } catch (err) {
    console.error(err);
    setStatus('Connection failed', 'error');
    addLog('Init error: ' + err.message, 'error');
  }
}

// ─── UPTIME TICKER ───────────────────────────────────────────
setInterval(() => {
  if (state.ledOnSince) {
    const sec = Math.floor((Date.now() - state.ledOnSince) / 1000);
    if (sec < 60)       statUptime.textContent = sec + 's';
    else if (sec < 3600) statUptime.textContent = Math.floor(sec/60) + 'm ' + (sec%60) + 's';
    else                statUptime.textContent = Math.floor(sec/3600) + 'h';
  } else {
    statUptime.textContent = '0s';
  }
}, 1000);

// ─── BOOT ────────────────────────────────────────────────────
init();