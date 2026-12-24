import { runBalanceLab } from './lab.js';
const raw=process.argv.slice(2).find((x)=>/^\d+$/.test(x));const matches=raw===undefined?2000:Number(raw);const report=await runBalanceLab(matches,20261222);console.log(JSON.stringify(report,null,2));
