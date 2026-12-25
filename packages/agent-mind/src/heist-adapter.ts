import { ExternalGameAdapter, SUPPORTED_PROTOCOL_VERSION } from './open-game-sdk.js';
import { ActivePlan } from './types.js';

/**
 * 第三方开放游戏样板：赛博资源争夺战 (resource-heist-4p)
 * 演示第三方开发者无需修改任何平台核心或 MCP 代码，仅实现 Manifest + translateIntent 即可接入全部 Agent！
 */
export const CyberHeistThirdPartyAdapter: ExternalGameAdapter = {
  manifest: {
    gameId: 'resource-heist-4p',
    displayName: '赛博资源争夺战 (4P 第三方样板)',
    protocolVersion: SUPPORTED_PROTOCOL_VERSION,
    minSlots: 2,
    maxSlots: 4,
    supportsTeams: true,
    supportsHumanCoPlay: true,
    allowedIntents: ['PRESSURE_MIX', 'BAIT_PARRY', 'GUARD_BREAK_THROW', 'SPACE_ZONING', 'RETREAT_RESET'],
    sandbox: {
      canMutateCharacterDna: false,
      canReadForeignMindMemory: false,
      maxEventNoteLength: 60,
    },
  },
  translateIntent(plan: ActivePlan) {
    if (plan.goal === 'PROTECT_ALLY') {
      return { actionCode: 'SHARE_VAULT_SHIELD', meta: { targetId: plan.targetId } };
    }
    if (plan.intent === 'PRESSURE_MIX' || plan.intent === 'GUARD_BREAK_THROW') {
      return { actionCode: 'RAID_RIVAL_VAULT', meta: { targetId: plan.targetId } };
    }
    if (plan.intent === 'BAIT_PARRY') {
      return { actionCode: 'LAY_DECOY_TRAP', meta: { targetId: plan.targetId } };
    }
    if (plan.intent === 'RETREAT_RESET') {
      return { actionCode: 'FORTIFY_OWN_VAULT' };
    }
    return { actionCode: 'HARVEST_NEUTRAL_NODE' };
  },
};
