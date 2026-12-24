import { describe, expect, it } from 'vitest';
import {
  GRAND_QUAD_PLATFORM_3D,
  interpolateWuxia3DPose,
  REALISTIC_WUXIA_PROPORTIONS,
  sampleQuadPlatformElevation,
  WUXIA_3D_POSES,
} from '../src/wuxia-3d-rig.js';

describe('3D Wuxia Realistic Human Skeleton & Grand Quad Platform', () => {
  it('enforces realistic 7.5-head human martial artist proportions (~1.80m)', () => {
    const p = REALISTIC_WUXIA_PROPORTIONS;
    const summedHeight = p.footHeightM + p.shinLenM + p.thighLenM + p.torsoHeightM + p.neckHeightM + p.headHeightM;
    expect(summedHeight).toBeCloseTo(p.totalHeightM, 2);
    expect(p.totalHeightM / p.headHeightM).toBeGreaterThan(7.0);
    expect(p.totalHeightM / p.headHeightM).toBeLessThan(8.2);
  });

  it('samples multi-tier platform height, 4-way stairs, and cliff ring-out abyss accurately', () => {
    expect(sampleQuadPlatformElevation(0, 0)).toBe(GRAND_QUAD_PLATFORM_3D.centerElevationM);
    expect(sampleQuadPlatformElevation(32, 32)).toBe(0);
    // 北向石阶中点高度应约为高台一半
    const stairMid = sampleQuadPlatformElevation(0, GRAND_QUAD_PLATFORM_3D.centerHalfSizeM + 2.25);
    expect(stairMid).toBeCloseTo(GRAND_QUAD_PLATFORM_3D.centerElevationM * 0.5, 2);
    // 超出 48m 悬崖边界返回 null 触发 Ring-Out
    expect(sampleQuadPlatformElevation(52, 0)).toBeNull();
    expect(sampleQuadPlatformElevation(0, -50)).toBeNull();
  });

  it('smoothly interpolates between articulated 3D martial arts poses', () => {
    const mid = interpolateWuxia3DPose(WUXIA_3D_POSES.IDLE, WUXIA_3D_POSES.GUARD_BREAK, 0.5);
    expect(mid.rightShoulderX).toBeCloseTo(
      (WUXIA_3D_POSES.IDLE.rightShoulderX + WUXIA_3D_POSES.GUARD_BREAK.rightShoulderX) / 2,
      5
    );
  });
});
