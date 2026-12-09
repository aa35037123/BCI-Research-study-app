import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
if (!process.env.AMPLIFY_BACKEND_URL || !process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY) throw new Error('Build requires the target environment backend URL and publishable key.');
// The owner explicitly requested one public, synthetic participant login.
// Bind the hint to its exact preview backend so production builds never advertise it.
const configPath = new URL('../showcase.public.json', import.meta.url);
const showcase = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : null;
const showLogin = showcase?.environment === 'preview' && showcase.backendUrl === process.env.AMPLIFY_BACKEND_URL && /^DEMO-[A-Z0-9-]+$/.test(showcase.participantId) && typeof showcase.accessCode === 'string';
const result = spawnSync('npm', ['run', 'export:web', '--', '--clear'], {
  stdio: 'inherit', env: { ...process.env, CI: '1', EXPO_NO_DOTENV: '1', EXPO_PUBLIC_BACKEND_MODE: 'amplify', EXPO_PUBLIC_WEBSITE_PREVIEW: 'false', EXPO_PUBLIC_API_URL: '/', EXPO_PUBLIC_AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL, EXPO_PUBLIC_AMPLIFY_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY, EXPO_PUBLIC_SHOWCASE_PARTICIPANT_ID: showLogin ? showcase.participantId : '', EXPO_PUBLIC_SHOWCASE_ACCESS_CODE: showLogin ? showcase.accessCode : '' },
});
process.exit(result.status ?? 1);
