// Genera las claves VAPID para los avisos push de VotaCOAC. Ejecuta: node scripts/vapid-keys.mjs
// Guarda VAPID_PRIVATE_KEY como secreto del alojamiento: nunca la subas al repositorio.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${d}\nVAPID_SUBJECT=https://votacoac.es`);
