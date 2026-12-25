import { ActivePlan, FighterIntent, GoalType } from './types.js';

export type GameAdapterId = 'fighter-2d' | 'drift-kart-3d' | 'wuxia-3d';

export interface AdaptedGameCommand {
  gameId: GameAdapterId;
  tacticCode: string;
  laneChoice?: 'AUTO' | 'INNER' | 'LEFT' | 'CENTER' | 'RIGHT' | 'OUTER';
  itemPolicy?: 'USE_NOW' | 'HOLD' | 'SAVE_FOR_LEADER' | 'SAVE_FOR_RIVAL';
  degraded: boolean;
  reason: string;
}

export interface GameAdapter {
  readonly gameId: GameAdapterId;
  translatePlan(plan: ActivePlan): AdaptedGameCommand;
}

/**
 * 1. 2D 街机格斗适配器：将统一高层意图映射到格斗立回战术
 */
export const Fighter2DAdapter: GameAdapter = {
  gameId: 'fighter-2d',
  translatePlan(plan: ActivePlan): AdaptedGameCommand {
    const map: Record<FighterIntent, string> = {
      PRESSURE_MIX: 'PRESSURE',
      BAIT_PARRY: 'BAIT_PARRY',
      GUARD_BREAK_THROW: 'GUARD_BREAK',
      SPACE_ZONING: 'BALANCED',
      RECKLESS_ALL_IN: 'PRESSURE',
      RETREAT_RESET: 'RETREAT_RESET',
    };
    return {
      gameId: 'fighter-2d',
      tacticCode: map[plan.intent] ?? 'BALANCED',
      degraded: plan.degraded,
      reason: plan.reason,
    };
  },
};

/**
 * 2. 3D 极速道具赛适配器：将统一高层意图与目标映射到赛车战术、选道与道具策略
 */
export const DriftKart3DAdapter: GameAdapter = {
  gameId: 'drift-kart-3d',
  translatePlan(plan: ActivePlan): AdaptedGameCommand {
    const tacticMap: Record<FighterIntent, string> = {
      PRESSURE_MIX: 'OVERTAKE_PUSH',
      BAIT_PARRY: 'DRAFT_AND_WAIT',
      GUARD_BREAK_THROW: 'REVENGE_BUMP',
      SPACE_ZONING: 'NORMAL_RACE',
      RECKLESS_ALL_IN: 'REVENGE_BUMP',
      RETREAT_RESET: 'DEFEND_LINE',
    };
    const laneMap: Record<FighterIntent, AdaptedGameCommand['laneChoice']> = {
      PRESSURE_MIX: 'INNER',
      BAIT_PARRY: 'OUTER',
      GUARD_BREAK_THROW: 'CENTER',
      SPACE_ZONING: 'AUTO',
      RECKLESS_ALL_IN: 'INNER',
      RETREAT_RESET: 'OUTER',
    };
    const itemPolicyMap: Record<GoalType, AdaptedGameCommand['itemPolicy']> = {
      WIN_CLEAN: 'SAVE_FOR_LEADER',
      SAVE_PRIDE: 'USE_NOW',
      REVENGE_TARGET: 'SAVE_FOR_RIVAL',
      PROTECT_ALLY: 'HOLD',
      BAIT_AND_PUNISH: 'HOLD',
      SURVIVE_TIME: 'HOLD',
    };

    return {
      gameId: 'drift-kart-3d',
      tacticCode: plan.goal === 'PROTECT_ALLY' ? 'PROTECT_TEAMMATE' : (tacticMap[plan.intent] ?? 'NORMAL_RACE'),
      laneChoice: laneMap[plan.intent] ?? 'AUTO',
      itemPolicy: itemPolicyMap[plan.goal] ?? 'HOLD',
      degraded: plan.degraded,
      reason: plan.reason,
    };
  },
};

/**
 * 3. 3D 玄天四方台适配器：将统一高层意图映射到开放悬崖台战术
 */
export const Wuxia3DAdapter: GameAdapter = {
  gameId: 'wuxia-3d',
  translatePlan(plan: ActivePlan): AdaptedGameCommand {
    let tacticCode = 'DUEL_TARGET';
    if (plan.goal === 'PROTECT_ALLY') tacticCode = 'PROTECT_ALLY';
    else if (plan.goal === 'SURVIVE_TIME') tacticCode = 'SEEK_HEAL';
    else if (plan.intent === 'RECKLESS_ALL_IN' || plan.intent === 'GUARD_BREAK_THROW') tacticCode = 'EDGE_KNOCKOFF';
    else if (plan.intent === 'RETREAT_RESET' || plan.intent === 'SPACE_ZONING') tacticCode = 'FLANK_KITE';

    return {
      gameId: 'wuxia-3d',
      tacticCode,
      degraded: plan.degraded,
      reason: plan.reason,
    };
  },
};

const ADAPTER_REGISTRY: Record<GameAdapterId, GameAdapter> = {
  'fighter-2d': Fighter2DAdapter,
  'drift-kart-3d': DriftKart3DAdapter,
  'wuxia-3d': Wuxia3DAdapter,
};

export function getGameAdapter(gameId: GameAdapterId): GameAdapter {
  return ADAPTER_REGISTRY[gameId];
}
