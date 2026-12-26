// Stands in for `cloudflare:workers` in tests (see vite.config.ts). test-app.ts fills in `env`.
export const env: Record<string, unknown> = {};

const background: Promise<unknown>[] = [];
export const waitUntil = (p: Promise<unknown>) => void background.push(p);

/** Waits for work the routes left running after their response. */
export const settled = () => Promise.all(background.splice(0));
