export const portalState = {
  user: null,
  sandboxOrigin: '',
  games: [],
  characters: [],
  currentRoom: null,
  currentGame: null,
  sessionByokPresets: [], // Session-only BYOK kept purely in memory (never touches disk or iframe!)
  sessionDefaults: { fastId: '', slowId: '' },
  ws: null,
};

export async function apiGet(url) {
  const r = await fetch(url, { credentials: 'include' });
  return r.json();
}

export async function apiPost(url, body = {}) {
  const r = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json();
}

export async function apiDelete(url) {
  const r = await fetch(url, { method: 'DELETE', credentials: 'include' });
  return r.json();
}

export function getAllAvailablePresets() {
  const cloud = (portalState.user?.modelPresets || []).map((p) => ({ ...p, storage: 'cloud' }));
  const mem = portalState.sessionByokPresets.map((p) => ({ ...p, storage: 'session' }));
  return [...mem, ...cloud];
}

export function getActiveSessionByokPayload() {
  const out = {};
  const f = portalState.sessionByokPresets.find((p) => p.id === portalState.sessionDefaults.fastId)
    || portalState.sessionByokPresets.find((p) => p.tier === 'fast');
  const s = portalState.sessionByokPresets.find((p) => p.id === portalState.sessionDefaults.slowId)
    || portalState.sessionByokPresets.find((p) => p.tier === 'slow');
  if (f) out.fast = { baseUrl: f.baseUrl, apiKey: f.apiKey, model: f.model };
  if (s) out.slow = { baseUrl: s.baseUrl, apiKey: s.apiKey, model: s.model };
  return (out.fast || out.slow) ? out : undefined;
}
