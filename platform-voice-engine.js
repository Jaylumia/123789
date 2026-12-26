/**
 * Agent Arena 实时开黑语音引擎 v2.0 (Phase 19)
 * 优先支持通过后端 /api/tts-proxy 调用 OpenAI 兼容神经语音 (tts-1 / CosyVoice / Edge-TTS 网关)，
 * 未配置神经语音时无缝自动回退浏览器原生 Web Speech API，按 MBTI 自动分化音色与语速！
 */
(function initAgentArenaVoiceEngineV2() {
  let enabled = false;
  let neuralCfg = null; // { baseUrl, apiKey, model, presetId }
  const queue = [];
  let speaking = false;
  let currentAudio = null;

  const MBTI_VOICES = {
    E: ['nova', 'shimmer', 'alloy'],
    I: ['onyx', 'echo', 'fable'],
  };

  function deriveParams(mbti = 'INTP') {
    const s = String(mbti || 'INTP').toUpperCase();
    const isE = s.startsWith('E');
    const isT = s.includes('T');
    const isP = s.endsWith('P');
    const pitch = isP ? (isE ? 1.12 : 0.96) : (isT ? 0.88 : 1.04);
    const rate = isE ? 1.15 : 1.0;
    const pool = MBTI_VOICES[isE ? 'E' : 'I'];
    const voice = pool[s.charCodeAt(1) % pool.length] || 'alloy';
    return { pitch, rate, voice };
  }

  async function playNeuralOrFallback(item) {
    const p = deriveParams(item.mbti);
    if (neuralCfg && (neuralCfg.presetId || (neuralCfg.baseUrl && neuralCfg.apiKey))) {
      try {
        const resp = await fetch('/api/tts-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...neuralCfg, voice: p.voice, input: item.text }),
        });
        if (resp.ok) {
          const blob = await resp.blob();
          const url = URL.createObjectURL(blob);
          await new Promise((resolve) => {
            const audio = new Audio(url);
            currentAudio = audio;
            audio.onended = () => { URL.revokeObjectURL(url); currentAudio = null; resolve(); };
            audio.onerror = () => { URL.revokeObjectURL(url); currentAudio = null; resolve(); };
            audio.play().catch(() => { URL.revokeObjectURL(url); currentAudio = null; resolve(); });
          });
          return;
        }
      } catch {}
    }

    // 自动回退浏览器 Web Speech API
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      await new Promise((resolve) => {
        try {
          const u = new SpeechSynthesisUtterance(item.text);
          u.lang = 'zh-CN';
          u.pitch = item.pitch ?? p.pitch;
          u.rate = item.rate ?? p.rate;
          u.onend = resolve;
          u.onerror = resolve;
          window.speechSynthesis.speak(u);
        } catch { resolve(); }
      });
    }
  }

  async function pump() {
    if (!enabled || speaking || queue.length === 0) return;
    const item = queue.shift();
    if (!item || !item.text) return;
    speaking = true;
    try {
      await playNeuralOrFallback(item);
    } finally {
      speaking = false;
      pump();
    }
  }

  window.AGENT_ARENA_VOICE = {
    isEnabled() { return enabled; },
    configureNeuralTts(cfg) { neuralCfg = cfg || null; },
    setEnabled(flag) {
      enabled = Boolean(flag);
      if (!enabled) this.clear();
      return enabled;
    },
    toggle() { return this.setEnabled(!enabled); },
    speak(who, text, mbti = 'INTP') {
      if (!enabled || !text) return;
      const clean = String(text).replace(/[\r\n]/g, ' ').trim().slice(0, 100);
      if (!clean) return;
      if (queue.length >= 6) queue.shift();
      queue.push({ who, text: `${who}说：${clean}`, mbti });
      pump();
    },
    clear() {
      queue.length = 0;
      speaking = false;
      if (currentAudio) { try { currentAudio.pause(); } catch {} currentAudio = null; }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    },
  };
})();
