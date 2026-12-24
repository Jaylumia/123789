export const ARCADE_STAGE_IDS = [
  'neon_rooftop',
  'cyber_harbor',
  'crimson_ruins',
] as const;

export type ArcadeStageId = (typeof ARCADE_STAGE_IDS)[number];

export interface ArcadeStageDefinition {
  id: ArcadeStageId;
  name: string;
  subtitle: string;
  skyTop: string;
  skyBottom: string;
  horizonGlow: string;
  floorTop: string;
  floorBottom: string;
  accentColor: string;
  weather: 'neon_rain' | 'searchlights' | 'floating_embers';
  ambientDescription: string;
}

export const ARCADE_STAGES: Record<ArcadeStageId, ArcadeStageDefinition> = {
  neon_rooftop: {
    id: 'neon_rooftop',
    name: '霓虹天台道场',
    subtitle: 'NEON ROOFTOP DOJO · 细雨夜战',
    skyTop: '#060918',
    skyBottom: '#171d3d',
    horizonGlow: '#00d2ff',
    floorTop: '#1c2438',
    floorBottom: '#0b0f1a',
    accentColor: '#38bdf8',
    weather: 'neon_rain',
    ambientDescription: '高空霓虹天台，细雨打湿木质地板，远方摩天大楼灯光闪烁',
  },
  cyber_harbor: {
    id: 'cyber_harbor',
    name: '赛博铁笼港口',
    subtitle: 'CYBER HARBOR RING · 探照灯围观',
    skyTop: '#08101c',
    skyBottom: '#1a2a3a',
    horizonGlow: '#fbbf24',
    floorTop: '#262b34',
    floorBottom: '#101319',
    accentColor: '#fbbf24',
    weather: 'searchlights',
    ambientDescription: '深夜集装箱港口擂台，探照灯扫过铁丝网，围观剪影呐喊助威',
  },
  crimson_ruins: {
    id: 'crimson_ruins',
    name: '烈焰废墟擂台',
    subtitle: 'CRIMSON RUINS · 残阳火星',
    skyTop: '#1a070d',
    skyBottom: '#4a151b',
    horizonGlow: '#ff4560',
    floorTop: '#2b1b1d',
    floorBottom: '#120a0b',
    accentColor: '#ff4560',
    weather: 'floating_embers',
    ambientDescription: '残阳下的石柱废墟，火星随风飘散，空气灼热',
  },
};
