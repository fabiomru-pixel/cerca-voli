// Notifiche push senza contenuto: il telefono viene svegliato e chiede i dettagli al server.
const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (o) => b64(new TextEncoder().encode(JSON.stringify(o)));
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

async function keys(env) {
  let k = await env.DB.get('vapid', 'json');
  if (!k) {
    const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
    k = { pub: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), priv: await crypto.subtle.exportKey('jwk', pair.privateKey) };
    await env.DB.put('vapid', JSON.stringify(k));
  }
  return k;
}
export const vapidPublicKey = async (env) => (await keys(env)).pub;

const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function validEndpoint(e) {
  try { const u = new URL(e); return u.protocol === 'https:' && HOSTS.some((h) => h.test(u.hostname)); } catch { return false; }
}

export async function sendPush(env, endpoint) {
  const k = await keys(env);
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: env.PUSH_CONTACT || 'mailto:cerca-voli@example.com' };
  const data = `${text({ typ: 'JWT', alg: 'ES256' })}.${text(claims)}`;
  const key = await crypto.subtle.importKey('jwk', k.priv, ALG, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(data));
  const r = await fetch(endpoint, { method: 'POST', headers: { TTL: '86400', Urgency: 'high', Authorization: `vapid t=${data}.${b64(sig)}, k=${k.pub}` } });
  return r.status;
}
