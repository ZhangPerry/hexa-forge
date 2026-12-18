(function () {
  const BEST_KEY = "hexa_forge_best_v1";
  const DIRS = [
    [1, 0], [1, -1], [0, -1],
    [-1, 0], [-1, 1], [0, 1]
  ];

  const TIER_STYLES = {
    1:   { fill: "#f59e0b", stroke: "#fef3c7", text: "#0b0f17" },
    2:   { fill: "#f97316", stroke: "#ffedd5", text: "#0b0f17" },
    4:   { fill: "#10b981", stroke: "#d1fae5", text: "#052e16" },
    8:   { fill: "#06b6d4", stroke: "#cffafe", text: "#083344" },
    16:  { fill: "#3b82f6", stroke: "#dbeafe", text: "#eff6ff" },
    32:  { fill: "#8b5cf6", stroke: "#ede9fe", text: "#faf5ff" },
    64:  { fill: "#f43f5e", stroke: "#ffe4e6", text: "#fff1f2" },
    128: { fill: "#fde047", stroke: "#ffffff", text: "#1c1917" },
    256: { fill: "#34d399", stroke: "#ffffff", text: "#022c22" },
    512: { fill: "#f472b6", stroke: "#ffffff", text: "#500724" }
  };

  function styleForTier(val) {
    return TIER_STYLES[val] || { fill: "#e2e8f0", stroke: "#ffffff", text: "#0f172a" };
  }

  // Generate 19-cell axial hex grid (radius 2)
  const CELLS = [];
  const CELL_MAP = new Map();
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      if (Math.abs(q + r) <= 2) {
        const key = `${q},${r}`;
        const cell = { q, r, key, value: 0, pop: 0 };
        CELLS.push(cell);
        CELL_MAP.set(key, cell);
      }
    }
  }

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const elScore = document.getElementById("hud-score");
  const elBest = document.getElementById("hud-best");
  const elTier = document.getElementById("hud-tier");
  const elCur = document.getElementById("cur-piece");
  const elNext = document.getElementById("next-piece");
  const elHammerBtn = document.getElementById("btn-hammer");
  const elHammerCount = document.getElementById("hammer-count");
  const elMuteBtn = document.getElementById("btn-mute");
  const elPauseBtn = document.getElementById("btn-pause");
  const ovStart = document.getElementById("overlay-start");
  const ovPause = document.getElementById("overlay-pause");
  const ovGameOver = document.getElementById("overlay-gameover");
  const elFinalScore = document.getElementById("final-score");
  const elFinalBest = document.getElementById("final-best");
  const elFinalTier = document.getElementById("final-tier");

  let state = "start"; // start | playing | paused | gameover
  let score = 0;
  let best = Number(localStorage.getItem(BEST_KEY) || 0);
  let maxTier = 1;
  let curPiece = 1;
  let nextPiece = 2;
  let hammers = 1;
  let mergesSinceHammer = 0;
  let hammerArmed = false;
  let hoverKey = null;

  let width = 800;
  let height = 600;
  let dpr = 1;
  let centerX = 400;
  let centerY = 270;
  let hexRadius = 46;

  const particles = [];
  const toasts = [];
  const roundEndListeners = [];

  function pickPiece() {
    const roll = Math.random();
    if (maxTier >= 16) {
      if (roll < 0.42) return 1;
      if (roll < 0.74) return 2;
      if (roll < 0.93) return 4;
      return 8;
    }
    if (maxTier >= 4) {
      if (roll < 0.5) return 1;
      if (roll < 0.84) return 2;
      return 4;
    }
    return roll < 0.62 ? 1 : 2;
  }

  function applyChipStyle(el, val) {
    const st = styleForTier(val);
    el.textContent = String(val);
    el.style.background = st.fill;
    el.style.color = st.text;
    el.style.border = `2px solid ${st.stroke}`;
  }

  function syncHud() {
    elScore.textContent = String(score);
    elBest.textContent = String(best);
    elTier.textContent = String(maxTier);
    elHammerCount.textContent = String(hammers);
    elHammerBtn.disabled = hammers <= 0 || state !== "playing";
    elHammerBtn.setAttribute("aria-pressed", hammerArmed ? "true" : "false");
    applyChipStyle(elCur, curPiece);
    applyChipStyle(elNext, nextPiece);
  }

  function axialToPixel(q, r) {
    const x = centerX + hexRadius * (Math.sqrt(3) * q + (Math.sqrt(3) / 2) * r);
    const y = centerY + hexRadius * (1.5 * r);
    return { x, y };
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    width = Math.max(300, Math.floor(rect.width));
    height = Math.max(300, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Reserve clean bottom clearance for the floating queue dock so hexes never collide with it
    const usableH = Math.max(220, height - 86);
    const maxRByW = (width - 36) / (5 * Math.sqrt(3));
    const maxRByH = (usableH - 32) / 8.2;
    hexRadius = Math.max(24, Math.min(58, Math.floor(Math.min(maxRByW, maxRByH))));
    centerX = width / 2;
    centerY = usableH / 2 + 8;
  }

  function spawnBurst(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.35;
      const spd = 1.4 + Math.random() * 3.2;
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        color,
        r: 2.5 + Math.random() * 2.5
      });
    }
  }

  function spawnToast(text, x, y, color = "#fde047") {
    // Anchor high-visibility combo toast above the top edge of the hex board so it never obscures tiles
    const safeY = Math.max(34, Math.min(y, centerY - hexRadius * 3.65));
    toasts.push({ text, x, y: safeY, vy: -0.65, life: 1, color });
  }

  function findConnectedGroup(startCell) {
    const targetVal = startCell.value;
    if (!targetVal) return [];
    const visited = new Set([startCell.key]);
    const queue = [startCell];
    const group = [];
    while (queue.length > 0) {
      const cur = queue.shift();
      group.push(cur);
      for (const [dq, dr] of DIRS) {
        const nb = CELL_MAP.get(`${cur.q + dq},${cur.r + dr}`);
        if (nb && nb.value === targetVal && !visited.has(nb.key)) {
          visited.add(nb.key);
          queue.push(nb);
        }
      }
    }
    return group;
  }

  function resolveMerges(pivotCell) {
    let chain = 0;
    while (true) {
      const group = findConnectedGroup(pivotCell);
      if (group.length < 3) break;
      chain++;
      const prevVal = pivotCell.value;
      const nextVal = prevVal * 2;
      for (const c of group) {
        if (c !== pivotCell) {
          const pos = axialToPixel(c.q, c.r);
          spawnBurst(pos.x, pos.y, styleForTier(prevVal).fill, 8);
          c.value = 0;
        }
      }
      pivotCell.value = nextVal;
      pivotCell.pop = 1;
      if (nextVal > maxTier) maxTier = nextVal;

      const gained = nextVal * group.length * chain;
      score += gained;
      if (score > best) {
        best = score;
        try { localStorage.setItem(BEST_KEY, String(best)); } catch {}
      }

      mergesSinceHammer++;
      if (mergesSinceHammer >= 6 && hammers < 3) {
        mergesSinceHammer = 0;
        hammers++;
        spawnToast("+1 FORGE HAMMER!", centerX, centerY - hexRadius * 3.9, "#34d399");
      }

      const pPos = axialToPixel(pivotCell.q, pivotCell.r);
      spawnBurst(pPos.x, pPos.y, styleForTier(nextVal).fill, 16);
      window.HexaAudio.merge(chain);
      const label = chain > 1 ? `CHAIN x${chain}! +${gained}` : `MERGE ${nextVal}  +${gained}`;
      spawnToast(label, centerX, centerY - hexRadius * 3.7, chain > 1 ? "#fde047" : "#f8fafc");
    }
  }

  function checkGameOver() {
    const empty = CELLS.some((c) => c.value === 0);
    if (!empty) {
      state = "gameover";
      hammerArmed = false;
      elFinalScore.textContent = String(score);
      elFinalBest.textContent = String(best);
      elFinalTier.textContent = String(maxTier);
      ovGameOver.classList.remove("hidden");
      window.HexaAudio.gameover();
      syncHud();
      roundEndListeners.forEach((fn) => { try { fn({ score, best, maxTier }); } catch {} });
    }
  }

  function handleCellClick(cell) {
    if (state !== "playing") return;

    if (hammerArmed) {
      if (cell.value > 0 && hammers > 0) {
        const pos = axialToPixel(cell.q, cell.r);
        spawnBurst(pos.x, pos.y, styleForTier(cell.value).fill, 18);
        cell.value = 0;
        hammers--;
        hammerArmed = false;
        window.HexaAudio.hammer();
        spawnToast("HEX CLEARED", centerX, centerY - hexRadius * 3.7, "#f59e0b");
        syncHud();
      }
      return;
    }

    if (cell.value !== 0) return;

    cell.value = curPiece;
    cell.pop = 1;
    score += curPiece;
    if (score > best) {
      best = score;
      try { localStorage.setItem(BEST_KEY, String(best)); } catch {}
    }
    window.HexaAudio.place();

    resolveMerges(cell);

    curPiece = nextPiece;
    nextPiece = pickPiece();
    syncHud();
    checkGameOver();
  }

  function findCellAt(px, py) {
    let bestCell = null;
    let bestDist = hexRadius * 0.92;
    for (const c of CELLS) {
      const pos = axialToPixel(c.q, c.r);
      const d = Math.hypot(px - pos.x, py - pos.y);
      if (d < bestDist) {
        bestDist = d;
        bestCell = c;
      }
    }
    return bestCell;
  }

  function startNewGame() {
    for (const c of CELLS) {
      c.value = 0;
      c.pop = 0;
    }
    score = 0;
    maxTier = 2;
    hammers = 1;
    mergesSinceHammer = 0;
    hammerArmed = false;

    // Seed 3 balanced starter tiles so the board feels immediately inviting & tactical
    CELL_MAP.get("-1,0").value = 1;
    CELL_MAP.get("1,0").value = 1;
    CELL_MAP.get("0,-1").value = 2;
    curPiece = 1;
    nextPiece = 2;

    state = "playing";
    ovStart.classList.add("hidden");
    ovPause.classList.add("hidden");
    ovGameOver.classList.add("hidden");
    syncHud();
  }

  function pauseGame() {
    if (state !== "playing") return;
    state = "paused";
    hammerArmed = false;
    ovPause.classList.remove("hidden");
    syncHud();
  }

  function resumeGame() {
    if (state !== "paused") return;
    state = "playing";
    ovPause.classList.add("hidden");
    syncHud();
  }

  function drawHex(cx, cy, r, fill, stroke, lineWidth = 2) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 180) * (60 * i - 30);
      const vx = cx + r * Math.cos(ang);
      const vy = cy + r * Math.sin(ang);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function render() {
    ctx.clearRect(0, 0, width, height);

    // Subtle outer halo behind the 19-hex board
    const bgGrad = ctx.createRadialGradient(centerX, centerY, hexRadius, centerX, centerY, hexRadius * 4.4);
    bgGrad.addColorStop(0, "rgba(245, 158, 11, 0.08)");
    bgGrad.addColorStop(1, "rgba(11, 15, 23, 0)");
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(centerX, centerY, hexRadius * 4.4, 0, Math.PI * 2);
    ctx.fill();

    // Draw all 19 hex cells
    for (const c of CELLS) {
      const { x, y } = axialToPixel(c.q, c.r);
      const isHover = hoverKey === c.key && state === "playing";

      // Base socket
      drawHex(x, y, hexRadius - 3, "#141d2e", isHover ? "rgba(245,158,11,0.65)" : "rgba(148,163,184,0.22)", isHover ? 2.5 : 1.5);

      if (c.value > 0) {
        if (c.pop > 0) c.pop = Math.max(0, c.pop - 0.08);
        const scale = 1 + Math.sin(c.pop * Math.PI) * 0.14;
        const st = styleForTier(c.value);
        const tileR = (hexRadius - 7) * scale;
        drawHex(x, y, tileR, st.fill, hammerArmed && isHover ? "#ef4444" : st.stroke, hammerArmed && isHover ? 3 : 2);

        // Inner crystal facet highlight
        drawHex(x, y - tileR * 0.12, tileR * 0.52, "rgba(255,255,255,0.16)", null, 0);

        ctx.fillStyle = st.text;
        ctx.font = `900 ${Math.round(hexRadius * (c.value >= 100 ? 0.42 : 0.52))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(c.value), x, y + 1);
      } else if (isHover && !hammerArmed) {
        const ghostSt = styleForTier(curPiece);
        ctx.save();
        ctx.globalAlpha = 0.34;
        drawHex(x, y, hexRadius - 8, ghostSt.fill, ghostSt.stroke, 1.5);
        ctx.restore();
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.life -= 0.035;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating combo toasts
    for (let i = toasts.length - 1; i >= 0; i--) {
      const t = toasts[i];
      t.y += t.vy;
      t.life -= 0.022;
      if (t.life <= 0) {
        toasts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.min(1, t.life * 1.4);
      ctx.font = "900 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "rgba(11, 15, 23, 0.78)";
      ctx.fillText(t.text, t.x + 1, t.y + 1);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }

    requestAnimationFrame(render);
  }

  // Pointer & keyboard handlers
  canvas.addEventListener("pointermove", (ev) => {
    const r = canvas.getBoundingClientRect();
    const cell = findCellAt(ev.clientX - r.left, ev.clientY - r.top);
    hoverKey = cell ? cell.key : null;
  });

  canvas.addEventListener("pointerleave", () => { hoverKey = null; });

  canvas.addEventListener("pointerdown", (ev) => {
    const r = canvas.getBoundingClientRect();
    const cell = findCellAt(ev.clientX - r.left, ev.clientY - r.top);
    if (cell) handleCellClick(cell);
  });

  document.getElementById("btn-play").addEventListener("click", startNewGame);
  document.getElementById("btn-resume").addEventListener("click", resumeGame);
  document.getElementById("btn-restart-pause").addEventListener("click", startNewGame);
  document.getElementById("btn-retry").addEventListener("click", startNewGame);

  elHammerBtn.addEventListener("click", () => {
    if (state !== "playing" || hammers <= 0) return;
    hammerArmed = !hammerArmed;
    syncHud();
  });

  elMuteBtn.addEventListener("click", () => {
    const m = window.HexaAudio.toggleMute();
    elMuteBtn.textContent = m ? "SFX OFF" : "SFX ON";
  });

  elPauseBtn.addEventListener("click", () => {
    if (state === "playing") pauseGame();
    else if (state === "paused") resumeGame();
  });

  window.addEventListener("keydown", (ev) => {
    const k = ev.key.toLowerCase();
    if (k === "p" || k === "escape") {
      if (state === "playing") pauseGame();
      else if (state === "paused") resumeGame();
    } else if (k === "m") {
      const m = window.HexaAudio.toggleMute();
      elMuteBtn.textContent = m ? "SFX OFF" : "SFX ON";
    } else if (k === "h" && state === "playing" && hammers > 0) {
      hammerArmed = !hammerArmed;
      syncHud();
    } else if ((k === "enter" || k === " ") && (state === "start" || state === "gameover")) {
      ev.preventDefault();
      startNewGame();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") pauseGame();
  });
  window.addEventListener("blur", () => {
    if (state === "playing") pauseGame();
  });

  window.addEventListener("resize", resize);

  // Clean multi-platform SDK bridge (GameMonetize / Y8 / GamePix / CrazyGames ready)
  window.__GAME_BRIDGE = {
    getState: () => ({ state, score, best, maxTier, hammers, hammerArmed, filledCount: CELLS.filter((c) => c.value > 0).length }),
    placeAt: (q, r) => { const c = CELL_MAP.get(`${q},${r}`); if (c) handleCellClick(c); },
    pause: pauseGame,
    resume: resumeGame,
    setMuted: (v) => { window.HexaAudio.setMuted(v); elMuteBtn.textContent = v ? "SFX OFF" : "SFX ON"; },
    onRoundEnd: (cb) => { if (typeof cb === "function") roundEndListeners.push(cb); }
  };

  resize();
  syncHud();
  requestAnimationFrame(render);
})();
