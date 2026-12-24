import { UgcGameManifest } from '@agent-arena/game-sdk';

export const DRIFT_KART_MANIFEST: UgcGameManifest = {
  game_id: 'drift-kart',
  version: '1.0.0',
  display_name: '极速道具赛 (Drift Kart)',
  developer_id: 'agent-arena-official',
  trust_tier: 'official',
  genre: 'drift_kart',
  supported_control_modes: ['ai_only', 'human_coop', 'human_mixed'],
  stat_weights_hint: {
    POW: 0.35, // 碰撞挤兑力
    AGI: 0.95, // 极速与加速
    VIT: 0.50, // 挨炸恢复速度
    TEC: 0.90, // 漂移集气与过弯贴边精度
    INT: 0.65, // 道具释放时机与战术服从
    LCK: 0.95, // 稀有道具抽率（过载追踪弹/相位护盾）
  },
  allow_official_career_write: true,
  original_content_attested: true,
  moderation_status: 'active',
};
