import { apiPost } from './api.js';

const STARTER_UGC_HTML = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><title>赛博猜拳决斗</title>
<style>body{margin:0;background:#080d1a;color:#fff;font-family:sans-serif;padding:24px;text-align:center;}
button{padding:10px 18px;margin:6px;border-radius:10px;border:none;background:#0284c7;color:#fff;font-weight:700;cursor:pointer;}
#log{margin-top:16px;padding:12px;background:#11192d;border-radius:12px;text-align:left;min-height:140px;font-size:13px;line-height:1.6;}</style>
</head><body>
<h2>✊ 赛博猜拳心理战（UGC 沙箱示例）</h2>
<p style="color:#94a3b8;font-size:13px;">通过 @arena/web-sdk 安全调用平台 AI 决策，零 Key 暴露！</p>
<div>
  <button onclick="play('石头')">✊ 石头</button>
  <button onclick="play('剪刀')">✌ 剪刀</button>
  <button onclick="play('布')">✋ 布</button>
</div>
<div id="log">等待初始化握手...</div>
<script>
let rivalName = '苏白';
window.addEventListener('load', async () => {
  const hs = await window.ArenaWebSDK.handshake({ gameId: 'cyber-rps-demo' });
  rivalName = hs.seats?.[1]?.character?.codename || '苏白';
  document.getElementById('log').innerHTML = '✅ 沙箱握手成功！你的 AI 对手是：<b>' + rivalName + '</b>';
});
async function play(myMove) {
  const log = document.getElementById('log');
  log.innerHTML = '🤔 ' + rivalName + ' 正在心理博弈思考中...';
  let aiMove = ['石头','剪刀','布'][Math.floor(Math.random()*3)];
  let say = '这把肯定能读穿你！';
  try {
    const res = await window.ArenaWebSDK.decide({
      gameId: 'cyber-rps-demo', seatIndex: 1, codename: rivalName, brainTier: 'fast', compactMode: true,
      systemPrompt: '你是' + rivalName + '，玩猜拳心理战，只输出JSON：{"act":"石头|剪刀|布","say":"12字内挑衅口语"}',
      userPrompt: '新一轮猜拳开始，请直接出招并说一句短话'
    });
    if (res?.decision?.act && ['石头','剪刀','布'].includes(res.decision.act)) aiMove = res.decision.act;
    if (res?.decision?.say) say = res.decision.say;
  } catch {}
  log.innerHTML = '你出了 <b>' + myMove + '</b> vs ' + rivalName + ' 出了 <b>' + aiMove + '</b><br/>💬 ' + rivalName + '：「' + say + '」';
}
</script></body></html>`;

export function initCreatorStudio({ onPublished }) {
  const readPayload = () => ({
    manifest: {
      gameId: document.getElementById('ugcGameId').value.trim(),
      displayName: document.getElementById('ugcDisplayName').value.trim(),
      category: document.getElementById('ugcCategory').value,
      defaultTier: document.getElementById('ugcTier').value,
      coverEmoji: document.getElementById('ugcEmoji').value.trim() || '🕹',
      description: document.getElementById('ugcDesc').value.trim(),
      entryFile: 'index.html',
      minSlots: 1,
      maxSlots: 2,
    },
    files: [{ path: 'index.html', content: document.getElementById('ugcHtmlCode').value }],
  });

  document.getElementById('loadStarterUgcBtn').addEventListener('click', () => {
    document.getElementById('ugcGameId').value = 'cyber-rps-demo';
    document.getElementById('ugcDisplayName').value = '赛博猜拳心理战';
    document.getElementById('ugcDesc').value = '30行代码接入 @arena/web-sdk 的社区 HTML5 AI 猜拳示例';
    document.getElementById('ugcEmoji').value = '✊';
    document.getElementById('ugcHtmlCode').value = STARTER_UGC_HTML;
    document.getElementById('ugcStatusMsg').textContent = '✨ 已填入示例模板，可点「安全扫描」或「沙箱预览」';
  });

  document.getElementById('ugcValidateBtn').addEventListener('click', async () => {
    const msg = document.getElementById('ugcStatusMsg');
    const r = await apiPost('/api/ugc/validate', readPayload());
    msg.style.color = r.ok ? '#34d399' : '#ff4560';
    msg.textContent = r.ok ? `✅ 安检通过！(${r.fileCount} 文件, ${(r.totalBytes / 1024).toFixed(1)} KB，无越权与路径穿越)` : `❌ 安检拦截：${(r.errors || []).join('；')}`;
  });

  document.getElementById('ugcPreviewBtn').addEventListener('click', () => {
    const html = document.getElementById('ugcHtmlCode').value;
    if (!html.trim()) return;
    const host = document.getElementById('ugcPreviewHost');
    host.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.srcdoc = html.replace('<head>', `<head><script src="${window.location.origin}/sdk/arena-web-sdk.js"></script>`);
    host.appendChild(iframe);
  });

  document.getElementById('ugcPublishBtn').addEventListener('click', async () => {
    const msg = document.getElementById('ugcStatusMsg');
    const r = await apiPost('/api/ugc/publish', readPayload());
    msg.style.color = r.ok ? '#34d399' : '#ff4560';
    msg.textContent = r.ok ? `🚀 发布成功！《${r.game.displayName}》已自动上架到「发现游戏」大厅！` : `❌ 发布失败：${(r.errors || [r.error]).join('；')}`;
    if (r.ok && onPublished) onPublished();
  });
}
