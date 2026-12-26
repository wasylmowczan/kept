import { describe, expect, it } from 'vitest';
import { areValidKeys, encrypt, fromBase64Url, toBase64Url } from './web-push';

// The example in RFC 8291, Appendix A.
const browser = {
	p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
	auth: 'BTBZMqHH6r4Tts7J_aSIgg'
};
const sender = {
	public: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
	private: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'
};

async function senderKeys(): Promise<CryptoKeyPair> {
	const raw = fromBase64Url(sender.public);
	const point = {
		kty: 'EC',
		crv: 'P-256',
		x: toBase64Url(raw.slice(1, 33)),
		y: toBase64Url(raw.slice(33))
	};
	const load = (jwk: JsonWebKey, uses: 'deriveBits'[]) =>
		crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, uses);
	return {
		publicKey: await load(point, []),
		privateKey: await load({ ...point, d: sender.private }, ['deriveBits'])
	};
}

describe('encrypt', () => {
	it('gives the message from the standard', async () => {
		const sealed = await encrypt(
			'When I grow up, I want to be a watermelon',
			browser,
			fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'),
			await senderKeys()
		);
		expect(toBase64Url(sealed)).toBe(
			'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
		);
	});
	it('never encrypts the same way twice', async () => {
		const [a, b] = [await encrypt('Milk', browser), await encrypt('Milk', browser)];
		expect(toBase64Url(a)).not.toBe(toBase64Url(b));
	});
});

it('recognises keys that cannot be used', async () => {
	expect(await areValidKeys(browser.p256dh, browser.auth)).toBe(true);
	expect(await areValidKeys(browser.p256dh.slice(4), browser.auth)).toBe(false);
	expect(await areValidKeys(browser.p256dh, 'dG9vIHNob3J0')).toBe(false);
	expect(await areValidKeys('not base64!', browser.auth)).toBe(false);
});
