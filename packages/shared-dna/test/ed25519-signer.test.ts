import { describe, expect, it } from 'vitest';
import {
  Ed25519CharacterSigner,
  Ed25519PublicVerifier,
  generateEd25519KeyPair,
  SignableCharacterPayload,
} from '../src/ed25519-signer.js';

describe('Ed25519 Asymmetric Signer & Key Rotation', () => {
  const samplePayload: SignableCharacterPayload = {
    character_id: 'chr_ed25519_01',
    schema_version: '0.2-lite',
    generator_version: '1.2.0',
    char_seed: 'seed_20261224',
    dna: { stats: { POW: 70, AGI: 50, VIT: 50, TEC: 45, INT: 45, LCK: 40 } },
  };

  it('signs with platform private key and verifies offline with third-party public key only', () => {
    const kp1 = generateEd25519KeyPair('k_2026_q4');
    const signer = new Ed25519CharacterSigner({
      activeKeyId: kp1.keyId,
      activePrivateKeyPem: kp1.privateKeyPem,
      publicKeyringPem: { [kp1.keyId]: kp1.publicKeyPem },
    });

    const sig = signer.sign(samplePayload);
    expect(signer.verify(samplePayload, sig)).toBe(true);

    // 第三方游戏仅持公开公钥即可离线验真
    const thirdPartyVerifier = new Ed25519PublicVerifier(signer.exportPublicKeyringPem());
    expect(thirdPartyVerifier.verify(samplePayload, sig)).toBe(true);

    // 篡改任意属性必须验签失败
    const tampered: SignableCharacterPayload = {
      ...samplePayload,
      dna: { stats: { POW: 90, AGI: 50, VIT: 50, TEC: 45, INT: 45, LCK: 40 } },
    };
    expect(thirdPartyVerifier.verify(tampered, sig)).toBe(false);
  });

  it('supports seamless key rotation while keeping old signatures verifiable', () => {
    const kOld = generateEd25519KeyPair('k_old');
    const kNew = generateEd25519KeyPair('k_new');

    const oldSigner = new Ed25519CharacterSigner({
      activeKeyId: kOld.keyId,
      activePrivateKeyPem: kOld.privateKeyPem,
      publicKeyringPem: { [kOld.keyId]: kOld.publicKeyPem },
    });
    const oldSig = oldSigner.sign(samplePayload);

    const rotatedSigner = new Ed25519CharacterSigner({
      activeKeyId: kNew.keyId,
      activePrivateKeyPem: kNew.privateKeyPem,
      publicKeyringPem: {
        [kOld.keyId]: kOld.publicKeyPem,
        [kNew.keyId]: kNew.publicKeyPem,
      },
    });
    expect(rotatedSigner.verify(samplePayload, oldSig)).toBe(true);
    const newSig = rotatedSigner.sign(samplePayload);
    expect(newSig.key_id).toBe('k_new');
    expect(rotatedSigner.verify(samplePayload, newSig)).toBe(true);
  });
});
