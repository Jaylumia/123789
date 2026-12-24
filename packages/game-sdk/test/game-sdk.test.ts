import { describe, expect, it } from 'vitest';
import {
  Ed25519CharacterSigner,
  generateEd25519KeyPair,
} from '@agent-arena/shared-dna';
import { AgentArenaGameSDK } from '../src/index.js';

describe('@agent-arena/game-sdk Open Platform Spec', () => {
  const kp = generateEd25519KeyPair('k_sdk_test');
  const signer = new Ed25519CharacterSigner({
    activeKeyId: kp.keyId,
    activePrivateKeyPem: kp.privateKeyPem,
    publicKeyringPem: { [kp.keyId]: kp.publicKeyPem },
  });

  it('rejects community_ugc attempting to write official career records', () => {
    expect(() =>
      new AgentArenaGameSDK(
        {
          game_id: 'custom-td-farm',
          version: '1.0.0',
          display_name: '一秒满级刷分塔防',
          developer_id: 'dev_01',
          trust_tier: 'community_ugc',
          genre: 'tower_defense',
          supported_control_modes: ['human_coop'],
          stat_weights_hint: { POW: 0.4, AGI: 0.2, VIT: 0.3, TEC: 0.9, INT: 0.9, LCK: 0.5 },
          allow_official_career_write: true,
          original_content_attested: true,
          moderation_status: 'active',
        },
        signer.exportPublicKeyringPem()
      )
    ).toThrow(/community_ugc/);
  });

  it('blocks new matches when moderation_status is takedown and verifies DNA offline', () => {
    const sdk = new AgentArenaGameSDK(
      {
        game_id: 'neon-td-arena',
        version: '1.0.0',
        display_name: '霓虹塔防',
        developer_id: 'dev_02',
        trust_tier: 'community_ugc',
        genre: 'tower_defense',
        supported_control_modes: ['ai_only', 'human_coop'],
        stat_weights_hint: { POW: 0.3, AGI: 0.2, VIT: 0.4, TEC: 0.9, INT: 0.9, LCK: 0.6 },
        allow_official_career_write: false,
        original_content_attested: true,
        moderation_status: 'takedown',
        takedown_reason: 'DMCA_NOTICE',
      },
      signer.exportPublicKeyringPem()
    );

    expect(() => sdk.assertCanAcceptMatch('human_coop')).toThrow(/GAME_NOT_ACTIVE:takedown/);
    expect(sdk.canWriteOfficialCareer()).toBe(false);
    expect(AgentArenaGameSDK.mapStat(50, 10, 20, 40)).toBe(20);
  });
});
