export type Emotion = 'NORMAL' | 'FRUSTRATED' | 'TILTED' | 'CONFIDENT' | 'OVERCONFIDENT' | 'RECOVERING';
export interface EmotionEvent { eventId: string; kind: 'setback' | 'success' | 'recovery'; intensity: number; }
export interface EmotionConfig { tiltResistance: number; enterThreshold: number; exitThreshold: number; cooldownFrames: number; }
export class RuntimeEmotionState {
  private seen = new Set<string>(); private lastFrame = 0; private cooldownUntil = 0; private stress = 0; private confidence = 0; private current: Emotion = 'NORMAL';
  constructor(private readonly config: EmotionConfig) {
    if (!Number.isFinite(config.tiltResistance) || config.tiltResistance < -100 || config.tiltResistance > 100 || config.enterThreshold <= config.exitThreshold || config.exitThreshold < 0 || config.cooldownFrames < 0) throw new RangeError('invalid emotion configuration');
  }
  get state(): Emotion { return this.current; }
  weights(): Readonly<Record<string, number>> { return this.current === 'TILTED' ? { retaliation: 0.3, gamble: 0.25, evade: -0.2 } : this.current === 'CONFIDENT' ? { engage: 0.15, objective: 0.1 } : this.current === 'OVERCONFIDENT' ? { gamble: 0.2, evade: -0.1 } : {}; }
  apply(event: EmotionEvent, frame: number): Emotion {
    if (!Number.isInteger(frame) || frame < this.lastFrame || frame < 0) throw new RangeError('frame must be a non-negative monotonic integer');
    this.lastFrame = frame;
    if (!event.eventId || this.seen.has(event.eventId)) return this.current;
    this.seen.add(event.eventId);
    if (!Number.isFinite(event.intensity) || event.intensity < 0 || event.intensity > 1) throw new RangeError('intensity must be within [0,1]');
    const resistance = (this.config.tiltResistance + 100) / 200;
    if (event.kind === 'setback') { this.stress += event.intensity * (1 - resistance); this.confidence = Math.max(0, this.confidence - event.intensity * 0.5); }
    else if (event.kind === 'success') { this.confidence += event.intensity * (0.5 + resistance * 0.5); this.stress = Math.max(0, this.stress - event.intensity * 0.2); }
    else { this.stress = Math.max(0, this.stress - event.intensity); this.confidence = Math.max(0, this.confidence - event.intensity * 0.1); }
    if (frame >= this.cooldownUntil) {
      const old = this.current;
      if (this.current === 'TILTED' || this.current === 'FRUSTRATED') { if (this.stress <= this.config.exitThreshold) this.current = 'RECOVERING'; else if (this.current !== 'TILTED' && this.stress >= this.config.enterThreshold) this.current = 'TILTED'; }
      else if (this.current === 'RECOVERING') { if (this.stress === 0) this.current = 'NORMAL'; }
      else if (this.confidence >= this.config.enterThreshold) this.current = 'OVERCONFIDENT';
      else if (this.confidence >= this.config.exitThreshold) this.current = 'CONFIDENT';
      else if (this.stress >= this.config.enterThreshold) this.current = 'TILTED';
      else if (this.stress >= this.config.exitThreshold) this.current = 'FRUSTRATED';
      if (old !== this.current) this.cooldownUntil = frame + this.config.cooldownFrames;
    }
    return this.current;
  }
}
