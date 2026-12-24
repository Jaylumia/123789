import { HmacSha256Signer } from '@agent-arena/shared-dna';
import { DevInMemoryCharacterStore, DevStubAuthProvider, callTool } from '@agent-arena/mcp-server';
const signer=new HmacSha256Signer({demo:'local-demo-secret-please-change'},'demo'); const store=new DevInMemoryCharacterStore(signer); const auth=new DevStubAuthProvider('demo-user');
for(let i=0;i<5;i++){const result=await callTool('mint_character',{codename:`Arena-${i+1}`,lore_prompt:i===2?'high luck tricky':'balanced fighter',style_tags:i===2?['wildcard','high_luck']:['balanced'],pool_type:'casual',idempotency_key:`demo-${i}`},{auth,store}); console.log(result.content[0]?.text);}
