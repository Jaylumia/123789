export * from './adapter.js'; export * from './emotion.js'; export * from './replay.js';
export type BehaviorIntent = 'ENGAGE' | 'EVADE' | 'PROTECT' | 'EXPLOIT' | 'RESOURCE' | 'GAMBLE' | 'RETALIATE' | 'SUPPORT' | 'OBJECTIVE';
export function scoreIntent(base: number, personalityWeight: number, emotionWeight: number, goalWeight: number, traitWeight: number): number { const values = [base, personalityWeight, emotionWeight, goalWeight, traitWeight]; if (values.some((value) => !Number.isFinite(value))) throw new RangeError('intent scores must be finite'); return values.reduce((sum, value) => sum + value, 0); }

export * from './manifest.js';
export * from './controller.js';
export * from './expression.js';
export * from './dialogue-bus.js';
