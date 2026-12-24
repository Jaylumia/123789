import { createHash } from 'node:crypto';
import { mapStatThreeAnchor, evaluateSafetyBounds } from '@agent-arena/engine-core';
import { getTrait, type CharacterRecord } from '@agent-arena/shared-dna';
export const FIGHTER_ACTIONS=['ADVANCE','RETREAT','LIGHT_PUNCH','HEAVY_PUNCH','LOW_SWEEP','UPPERCUT','PROJECTILE','JUMP_PRESSURE','THROW','PRECISION_GUARD','POWER_UP','SUPER'] as const;
export type FighterActionId=typeof FIGHTER_ACTIONS[number];
export type FighterStatus='STANDING'|'CROUCH_GUARD'|'HITSTUN'|'AIRBORNE'|'DOWNED';
export type ArenaAffixId='CORNER_BOUNCE'|'DOUBLE_METER'|'BLOOD_MOON'|'SUPPLY_ORB'|'HEAVY_AIR';
export interface FighterCombatant { id:string; characterId:string; x:number; y:number; hp:number; stun:number; meter:number; status:FighterStatus; hitstunFrames:number; facing:1|-1; traitId:string; genes:Record<string,number>; }
export interface FighterState { frame:number; turn:number; seed:number; affix:ArenaAffixId; players:[FighterCombatant,FighterCombatant]; winner?:string; events:FighterEvent[]; invalidated?:string; }
export interface FighterAction { actorId:string; actionId:FighterActionId; }
export interface FighterEvent { frame:number; kind:string; actorId?:string; targetId?:string; actionId?:string; amount?:number; detail?:string; }
export interface FighterRules { maxHp:number; maxStun:number; maxMeter:number; arenaWidth:number; decisionFrames:number; maxTurns:number; }
export const DEFAULT_FIGHTER_RULES:FighterRules={maxHp:1000,maxStun:100,maxMeter:3,arenaWidth:1000,decisionFrames:6,maxTurns:240};
const AFFIXES:ArenaAffixId[]=['CORNER_BOUNCE','DOUBLE_METER','BLOOD_MOON','SUPPLY_ORB','HEAVY_AIR'];
function rngFrom(seed:number){let s=seed>>>0;return()=>{s=(s+0x6d2b79f5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
export function createFighterState(seed:number,characters?:[CharacterRecord,CharacterRecord],ids=['P1','P2'] as [string,string],rules=DEFAULT_FIGHTER_RULES):FighterState{
 const random=rngFrom(seed), affix=AFFIXES[Math.floor(random()*AFFIXES.length)]!;
 const make=(i:0|1):FighterCombatant=>{const record=characters?.[i];return {id:ids[i],characterId:record?.characterId??ids[i],x:i===0?250:750,y:0,hp:rules.maxHp,stun:0,meter:0,status:'STANDING',hitstunFrames:0,facing:i===0?1:-1,traitId:record?.dna.traitId??'NONE',genes:record?{...record.dna.stats}:{POW:50,AGI:50,VIT:50,TEC:50,INT:50,LCK:50}};};
 return {frame:0,turn:0,seed,affix,players:[make(0),make(1)],events:[{frame:0,kind:'MATCH_STARTED',detail:`affix:${affix}`}]};
}
const spec:Record<FighterActionId,{startup:number;recovery:number;range:number;damage:number;stun:number}>={ADVANCE:{startup:0,recovery:0,range:0,damage:0,stun:0},RETREAT:{startup:0,recovery:0,range:0,damage:0,stun:0},LIGHT_PUNCH:{startup:4,recovery:8,range:125,damage:45,stun:10},HEAVY_PUNCH:{startup:9,recovery:17,range:155,damage:100,stun:24},LOW_SWEEP:{startup:8,recovery:18,range:135,damage:70,stun:20},UPPERCUT:{startup:6,recovery:25,range:150,damage:85,stun:22},PROJECTILE:{startup:12,recovery:16,range:450,damage:60,stun:14},JUMP_PRESSURE:{startup:8,recovery:10,range:165,damage:65,stun:16},THROW:{startup:5,recovery:22,range:90,damage:80,stun:25},PRECISION_GUARD:{startup:0,recovery:3,range:0,damage:0,stun:0},POWER_UP:{startup:0,recovery:6,range:0,damage:0,stun:0},SUPER:{startup:8,recovery:30,range:220,damage:260,stun:45}};
export function legalActions(state:FighterState,actorId:string):FighterActionId[]{const p=state.players.find(x=>x.id===actorId);if(!p||state.winner||state.invalidated)return [];if(p.hitstunFrames>0)return ['PRECISION_GUARD'];return FIGHTER_ACTIONS.filter(a=>a!=='SUPER'||p.meter>=3);}
function hitDamage(actor:FighterCombatant,target:FighterCombatant,action:FighterActionId,state:FighterState,rules:FighterRules):number{
 const base=spec[action].damage; if(!base)return 0;const power=mapStatThreeAnchor(actor.genes.POW!,{minVal:.85,baseVal:1,maxVal:1.15,lowExp:.8,highExp:.8});let damage=base*power;
 if(actor.traitId==='GLASS_CANNON')damage*=1.12;if(actor.traitId==='LAST_STAND_BERSERKER'&&actor.hp<=rules.maxHp*.3)damage*=1.2;if(actor.traitId==='BLOOD_PACT_GAMBLER'&&(action==='SUPER'||action==='UPPERCUT'))damage*=1.15;if(actor.traitId==='MOMENTUM_ENGINE'&&state.events.some(e=>e.actorId===actor.id&&e.kind==='HIT'))damage*=1.06;if(actor.traitId==='CHAOS_CATALYST'){const roll=((state.seed+state.turn*1103515245+actor.id.length*12345)>>>0)%2;damage*=roll?1.12:.92;}if(actor.traitId==='VENGEANCE_MARK'&&state.events.some(e=>e.kind==='HIT'&&e.targetId===actor.id))damage*=1.1;if(actor.traitId==='IRON_TURTLE')damage*=.9;
 if(state.affix==='BLOOD_MOON'&&actor.hp<=rules.maxHp*.3) damage*=1.25;if(target.traitId==='IRON_TURTLE')damage*=.9;
 if(action==='LOW_SWEEP'&&target.status==='STANDING')damage+=20;
 if(target.status==='CROUCH_GUARD'&&action!=='LOW_SWEEP'&&action!=='THROW'&&action!=='JUMP_PRESSURE')damage=0;
 const check=evaluateSafetyBounds(damage,0,650,[`base=${base}`,`power=${power}`,`trait=${actor.traitId}`,`affix=${state.affix}`]);if(!check.valid)throw new Error(`STAT_LIMIT_EXCEEDED ${JSON.stringify(check.violation)}`);return Math.round(check.value);
}
export function stepFighter(state:FighterState,actions:readonly FighterAction[],rules=DEFAULT_FIGHTER_RULES):FighterState{
 if(state.winner||state.invalidated)throw new Error('match is terminal');if(actions.length!==2||new Set(actions.map(a=>a.actorId)).size!==2)throw new Error('each fighter must submit exactly one action');
 const next=structuredClone(state) as FighterState;next.frame+=rules.decisionFrames;next.turn++;
 const picked=new Map<string,FighterActionId>();for(const a of actions){if(!FIGHTER_ACTIONS.includes(a.actionId))throw new Error(`unknown action ${a.actionId}`);if(!legalActions(state,a.actorId).includes(a.actionId))throw new Error(`illegal action ${a.actionId} by ${a.actorId}`);picked.set(a.actorId,a.actionId);}
 const old=state.players.map(p=>structuredClone(p)) as [FighterCombatant,FighterCombatant];
 for(const p of next.players){if(p.status==='CROUCH_GUARD')p.status='STANDING';p.hitstunFrames=Math.max(0,p.hitstunFrames-rules.decisionFrames);if(p.hitstunFrames===0&&(p.status==='HITSTUN'||p.status==='AIRBORNE'))p.status='STANDING';}
 for(let i=0;i<2;i++){const actor=next.players[i]!, target=next.players[1-i]!, action=picked.get(actor.id)!;if(action==='ADVANCE')actor.x+=actor.facing*mapStatThreeAnchor(actor.genes.AGI!,{minVal:22,baseVal:35,maxVal:48,lowExp:.9,highExp:.9});if(action==='RETREAT')actor.x-=actor.facing*mapStatThreeAnchor(actor.genes.AGI!,{minVal:22,baseVal:35,maxVal:48,lowExp:.9,highExp:.9});actor.x=Math.max(0,Math.min(rules.arenaWidth,actor.x));if(action==='PRECISION_GUARD')actor.status='CROUCH_GUARD';if(action==='POWER_UP'){actor.meter=Math.min(rules.maxMeter,actor.meter+(state.affix==='DOUBLE_METER'?2:1));actor.status='STANDING';}}
 const wallA=next.players[0]!,wallB=next.players[1]!;if(wallA.x>wallB.x){const mid=(wallA.x+wallB.x)/2;wallA.x=mid;wallB.x=mid;}
 for(let i=0;i<2;i++){const actor=next.players[i]!, target=next.players[1-i]!, action=picked.get(actor.id)!;if(action==='JUMP_PRESSURE'){actor.y=80;actor.status='AIRBORNE';continue;}if(!spec[action].damage)continue;if(action==='SUPER'){if(actor.meter<3)throw new Error('super requires full meter');actor.meter-=3;}const distance=Math.abs(actor.x-target.x);const effectiveRange=spec[action].range;if(distance>effectiveRange){next.events.push({frame:next.frame,kind:'WHIFF',actorId:actor.id,actionId:action});continue;}const damage=hitDamage(actor,target,action,state,rules);target.hp=Math.max(0,target.hp-damage);target.stun=Math.min(rules.maxStun,target.stun+spec[action].stun);target.hitstunFrames=Math.max(target.hitstunFrames,spec[action].recovery);target.status='HITSTUN';next.events.push({frame:next.frame,kind:damage>0?'HIT':'BLOCKED',actorId:actor.id,targetId:target.id,actionId:action,amount:damage});}
 for(const actor of next.players){const a=picked.get(actor.id)!;next.events.push({frame:next.frame,kind:'ACTION_ACCEPTED',actorId:actor.id,actionId:a});if(state.affix==='SUPPLY_ORB'&&next.turn%15===0)actor.meter=Math.min(rules.maxMeter,actor.meter+1);}
 const dead=next.players.filter(p=>p.hp===0);if(dead.length===2)next.winner='DRAW';else if(dead.length===1)next.winner=next.players.find(p=>p.hp>0)!.id;else if(next.turn>=rules.maxTurns)next.winner=next.players[0]!.hp===next.players[1]!.hp?'DRAW':next.players[0]!.hp>next.players[1]!.hp?next.players[0]!.id:next.players[1]!.id;
 for(const p of next.players){const check=evaluateSafetyBounds(p.hp,0,rules.maxHp,[`player:${p.id}:hp`]);if(!check.valid){next.invalidated=`STAT_LIMIT_EXCEEDED:${p.id}`;throw new Error(next.invalidated);}}
 return next;
}
export function stateHash(state:FighterState):string{return createHash('sha256').update(JSON.stringify(state)).digest('hex');}
export function fighterTraitDefinition(id:string){return getTrait(id);}







