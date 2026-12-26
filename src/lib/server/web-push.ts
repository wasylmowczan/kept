// Sends a message to a browser through its push service: encrypted for that browser (RFC 8291) and
// signed with Kept's own key (VAPID, RFC 8292).

export interface Subscription {
	endpoint: string;
	p256dh: string;
	auth: string;
	origin: string;
}
export interface Keys {
	publicKey: string;
	privateKey: JsonWebKey;
}

const EC = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };
/** How long a push service keeps a message for a browser that is not running. */
const TTL = 24 * 60 * 60;

const utf8 = (s: string) => new TextEncoder().encode(s);
export const toBase64Url = (b: ArrayBuffer | Uint8Array) =>
	btoa(String.fromCharCode(...new Uint8Array(b)))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
export const fromBase64Url = (s: string) =>
	Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function join(...parts: (Uint8Array | ArrayBuffer)[]) {
	const all = parts.map((p) => new Uint8Array(p));
	const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const p of all) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

const newKeyPair = (algorithm: typeof EC, uses: KeyUsage[]) =>
	crypto.subtle.generateKey(algorithm, true, uses) as Promise<CryptoKeyPair>;
type KeyUsage = 'sign' | 'verify' | 'deriveBits';

const rawPublic = async (key: CryptoKey) =>
	(await crypto.subtle.exportKey('raw', key)) as ArrayBuffer;

/** Makes the key pair that identifies this copy of Kept to push services. */
export async function newKeys(): Promise<Keys> {
	const pair = await newKeyPair(SIGN, ['sign', 'verify']);
	return {
		publicKey: toBase64Url(await rawPublic(pair.publicKey)),
		privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey
	};
}

const importPublic = (p256dh: string) =>
	crypto.subtle.importKey('raw', fromBase64Url(p256dh), EC, false, []);

/** Whether a browser's keys can be used to encrypt messages for it. */
export async function areValidKeys(p256dh: string, auth: string) {
	try {
		await importPublic(p256dh);
		return fromBase64Url(auth).length === 16;
	} catch {
		return false;
	}
}

async function hkdf(salt: BufferSource, secret: ArrayBuffer, info: BufferSource, bytes: number) {
	const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
	return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8);
}

/** The encrypted message. `salt` and `own` are new for every message, except in tests. */
export async function encrypt(
	message: string,
	to: Pick<Subscription, 'p256dh' | 'auth'>,
	salt = crypto.getRandomValues(new Uint8Array(16)),
	own?: CryptoKeyPair
) {
	own ??= await newKeyPair(EC, ['deriveBits']);
	const theirs = await importPublic(to.p256dh);
	const ownPublic = await rawPublic(own.publicKey);
	// Cloudflare's types call it `$public`, but the name is `public`.
	const agree = { name: 'ECDH', public: theirs } as unknown as Parameters<
		typeof crypto.subtle.deriveBits
	>[0];
	const shared = await crypto.subtle.deriveBits(agree, own.privateKey, 256);

	const about = join(utf8('WebPush: info\0'), fromBase64Url(to.p256dh), ownPublic);
	const secret = await hkdf(fromBase64Url(to.auth), shared, about, 32);
	const key = await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16);
	const iv = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12);

	const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
	// The 2 marks the end of the last, and here only, record.
	const plain = join(utf8(message), new Uint8Array([2]));
	const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, plain);
	const recordSize = new Uint8Array([0, 0, 16, 0]);
	return join(salt, recordSize, new Uint8Array([ownPublic.byteLength]), ownPublic, sealed);
}

/** Proves to the push service that the message comes from this copy of Kept. */
async function authorization(to: Subscription, keys: Keys) {
	const part = (o: object) => toBase64Url(utf8(JSON.stringify(o)));
	const claims = {
		aud: new URL(to.endpoint).origin,
		exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
		sub: to.origin
	};
	const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
	const key = await crypto.subtle.importKey('jwk', keys.privateKey, SIGN, false, ['sign']);
	const signature = await crypto.subtle.sign(
		{ name: 'ECDSA', hash: 'SHA-256' },
		key,
		utf8(unsigned)
	);
	return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}

/** Hands a message to the browser's push service, and returns its answer. */
export async function push(to: Subscription, message: string, keys: Keys): Promise<Response> {
	return fetch(to.endpoint, {
		method: 'POST',
		headers: {
			authorization: await authorization(to, keys),
			'content-type': 'application/octet-stream',
			'content-encoding': 'aes128gcm',
			ttl: String(TTL),
			urgency: 'high'
		},
		body: await encrypt(message, to)
	});
}
