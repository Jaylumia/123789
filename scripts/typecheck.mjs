import ts from 'typescript';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const sourceProjects=['packages/shared-dna','packages/engine-core','packages/mode-fighter','packages/mode-kart','packages/mode-wuxia','packages/agent-runtime','packages/agent-mind','packages/balance-lab','packages/mcp-server','packages/game-sdk','packages/platform-core','apps/api-server'];
const checkProjects=[...sourceProjects.map(p=>`${p}/tsconfig.test.json`),'apps/web-arena/tsconfig.json'];
function config(path){const full=resolve(root,path),read=ts.readConfigFile(full,ts.sys.readFile);if(read.error)throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText,'\n'));const parsed=ts.parseJsonConfigFileContent(read.config,ts.sys,resolve(root,path,'..'),undefined,full);if(parsed.errors.length)throw new Error(parsed.errors.map(e=>ts.flattenDiagnosticMessageText(e.messageText,'\n')).join('\n'));return parsed;}
function diagnosticsText(items){return ts.formatDiagnosticsWithColorAndContext(items,{getCanonicalFileName:f=>f,getCurrentDirectory:()=>root,getNewLine:()=>ts.sys.newLine});}
for(const path of sourceProjects){const parsed=config(`${path}/tsconfig.json`),program=ts.createProgram({rootNames:parsed.fileNames,options:parsed.options,projectReferences:parsed.projectReferences});const d=ts.getPreEmitDiagnostics(program);if(d.length){console.error(diagnosticsText(d));process.exitCode=1;break;}const emitted=program.emit();if(emitted.emitSkipped||emitted.diagnostics.length){console.error(diagnosticsText(emitted.diagnostics));process.exitCode=1;break;}}
if(!process.exitCode){for(const path of checkProjects){const parsed=config(path),program=ts.createProgram({rootNames:parsed.fileNames,options:{...parsed.options,noEmit:true},projectReferences:parsed.projectReferences}),d=ts.getPreEmitDiagnostics(program);if(d.length){console.error(diagnosticsText(d));process.exitCode=1;break;}}}
if(process.exitCode)throw new Error('workspace typecheck failed');
console.log(`Typecheck passed for ${sourceProjects.length} packages and ${checkProjects.length} source/test configurations.`);
