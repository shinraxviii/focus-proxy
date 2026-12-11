// Public web config from the Focus app (index.html); not a secret.
const FIREBASE_API_KEY = 'AIzaSyDB9EPuLVQXLhVBaZwIt0kQ-4GQQZjfT2g';
const PROJECT_ID = 'focus-app-38732';

// Warm-instance cache: ID token -> expiry of a passed check.
const passed = new Map();

// Returns null when the caller is the Focus owner, else { status, error }.
// 1. Firebase verifies the ID token and tells us whose it is.
// 2. config/access in Firestore names the owner (ownerUid). It is read with
//    the caller's own token, so Firestore's rules decide who may read it.
async function ownerCheck(header) {
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) return { status: 401, error: 'Sign in to Focus to use this.' };
  const idToken = m[1];
  const hit = passed.get(idToken);
  if (hit && hit > Date.now()) return null;
  try {
    const who = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!who.ok) return { status: 401, error: 'Focus sign-in expired. Reload the app.' };
    const uid = (await who.json()).users?.[0]?.localId;
    if (!uid) return { status: 401, error: 'Focus sign-in expired. Reload the app.' };
    const acc = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/config/access`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!acc.ok) return { status: 403, error: 'Not allowed.' };
    const ownerUid = (await acc.json()).fields?.ownerUid?.stringValue;
    if (!ownerUid || ownerUid !== uid) return { status: 403, error: 'Not allowed.' };
    if (passed.size > 50) passed.clear();
    passed.set(idToken, Date.now() + 10 * 60_000);
    return null;
  } catch (err) {
    return { status: 502, error: 'Could not check sign-in: ' + err.message };
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).end();

  // Owner only: this endpoint spends the Anthropic key, so it needs the
  // Focus app owner's Firebase ID token (see ownerCheck below).
  const denied = await ownerCheck(req.headers.authorization || '');
  if (denied) return res.status(denied.status).json({ error: denied.error });

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY env var is not set' });
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(req.body)
    });

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
