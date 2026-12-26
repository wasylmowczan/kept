import {
	Client,
	StreamableHTTPClientTransport,
	type OAuthClientProvider
} from '@modelcontextprotocol/client';
import { expect, test } from './app';

const CALLBACK = 'http://127.0.0.1:43219/callback';

/** An assistant that has asked to connect, and the page it wants the person to open. */
async function assistant(baseURL: string) {
	const saved: Record<string, unknown> = {};
	const provider: OAuthClientProvider = {
		redirectUrl: CALLBACK,
		clientMetadata: {
			client_name: 'Test Helper',
			redirect_uris: [CALLBACK],
			token_endpoint_auth_method: 'none',
			grant_types: ['authorization_code', 'refresh_token']
		},
		clientInformation: () => saved.client as never,
		saveClientInformation: (c) => void (saved.client = c),
		tokens: () => saved.tokens as never,
		saveTokens: (t) => void (saved.tokens = t),
		redirectToAuthorization: (url) => void (saved.url = String(url)),
		saveCodeVerifier: (v) => void (saved.verifier = v),
		codeVerifier: () => saved.verifier as string
	};
	const transport = () =>
		new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), { authProvider: provider });
	const first = transport();
	await new Client({ name: 'e2e', version: '1' }).connect(first).catch(() => {});
	return {
		page: saved.url as string,
		async finish(callback: string) {
			await first.finishAuth(new URL(callback).searchParams);
			const client = new Client({ name: 'e2e', version: '1' });
			await client.connect(transport());
			return client;
		}
	};
}

test('connects an assistant, shows its changes and disconnects it', async ({ kept, baseURL }) => {
	const { page } = kept;
	const helper = await assistant(baseURL!);
	await page.route('http://127.0.0.1:43219/**', (r) => r.fulfill({ body: 'Connected' }));

	await page.goto(helper.page);
	await expect(page.getByRole('heading', { name: 'Connect Test Helper?' })).toBeVisible();
	await expect(page.getByText('an app on this computer')).toBeVisible();
	await kept.button('Connect').click();
	await page.waitForURL(/\/callback\?/);
	const client = await helper.finish(page.url());

	await kept.open();
	const add = { name: 'create_item', arguments: { title: 'From the helper', when: 'today' } };
	expect((await client.callTool(add)).isError).toBeFalsy();
	await kept.reload();
	await expect(kept.row('From the helper')).toBeVisible();

	await page.locator('[aria-label="Account"]').first().click();
	await expect(page.getByText('Can read and change')).toBeVisible();
	await kept.button('Disconnect Test Helper').click();
	await expect(page.getByText('Test Helper is disconnected.')).toBeVisible();
	await expect(client.callTool(add)).rejects.toThrow();
});

// One test, as only a few assistants may register per minute.
test('gives no access when canceled, and only to read when that is chosen', async ({
	kept,
	baseURL
}) => {
	const { page } = kept;
	const helper = await assistant(baseURL!);
	await page.route('http://127.0.0.1:43219/**', (r) => r.fulfill({ body: 'Back' }));
	await page.goto(helper.page);
	await kept.button('Cancel').click();
	await page.waitForURL(/error=access_denied/);
	expect(page.url()).not.toContain('code=');

	await page.goto(helper.page);
	await page.getByLabel('Only read them').check();
	await kept.button('Connect').click();
	await page.waitForURL(/\/callback\?/);
	await page.waitForURL(/code=/);
	const client = await helper.finish(page.url());
	const { tools } = await client.listTools();
	expect(tools.map((t) => t.name)).not.toContain('create_item');
});
