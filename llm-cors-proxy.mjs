import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const TARGET_BASE = (process.env.TARGET_BASE || '').replace(/\/+$/, '');

if (!TARGET_BASE) {
  console.error('用法: $env:TARGET_BASE="https://你的API域名/v1"; node llm-cors-proxy.mjs');
  process.exit(1);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);

  const targetUrl = `${TARGET_BASE}${req.url}`;
  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: {
        'Content-Type': req.headers['content-type'] || 'application/json',
        ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
      },
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
    res.end(text);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: String(err) }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[LLM CORS Proxy] 已启动: http://127.0.0.1:${PORT} -> ${TARGET_BASE}`);
  console.log(`在游戏弹窗里把 Base URL 填为: http://127.0.0.1:${PORT} 即可绕过浏览器跨域！`);
});
