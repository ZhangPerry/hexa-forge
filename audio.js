(function () {
  const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
  let ctx = null;
  let muted = false;

  function ensureCtx() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, dur, type = "triangle", gainPeak = 0.14, delay = 0) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  window.HexaAudio = {
    isMuted: () => muted,
    setMuted: (val) => { muted = Boolean(val); },
    toggleMute: () => { muted = !muted; return muted; },
    place: () => tone(220, 0.09, "sine", 0.11),
    merge: (chainStep) => {
      const idx = Math.min(PENTATONIC.length - 1, Math.max(0, chainStep + 1));
      tone(PENTATONIC[idx], 0.22, "triangle", 0.16, 0);
      tone(PENTATONIC[Math.min(PENTATONIC.length - 1, idx + 2)], 0.28, "sine", 0.11, 0.05);
    },
    hammer: () => {
      tone(165, 0.18, "sawtooth", 0.12, 0);
      tone(110, 0.22, "triangle", 0.12, 0.06);
    },
    gameover: () => {
      tone(293.66, 0.2, "triangle", 0.12, 0);
      tone(220.0, 0.3, "triangle", 0.12, 0.14);
    }
  };
})();
