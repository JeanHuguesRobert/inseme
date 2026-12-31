// Interactive personal catalog probe. No inference path, API keys, or daemon.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, lstat, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const VAULT_KEY = 'openai_siwc_encryption_key';
export const VAULT_REF = `jhn-vault:${VAULT_KEY}`;
export function keyEncryption(value) {
  const key = Buffer.from(value, 'base64url');
  if (key.length !== 32 || key.toString('base64url') !== value) throw Error('invalid_vault_encryption_key');
  return {
    id: 'cogentia-siwc-vault-aes-gcm-v1',
    isAvailable: () => true,
    encrypt(plaintext) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decrypt(value) {
      const bytes = Buffer.from(value);
      if (bytes.length < 28) throw Error('invalid_ciphertext');
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

async function privateDir(path) {
  await mkdir(path, { mode: 0o700, recursive: true });
  const info = await lstat(path);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) throw Error('unsafe_state_directory');
}
// Use the already deployed instance-scoped lease. Only the encryption provider,
// never the value, leaves the callback within this trusted process.
export async function vaultEncryption(vault) {
  return vault.withSecret(VAULT_REF, async value => keyEncryption(value));
}

function safeError(error) {
  const raw = typeof error?.code === 'string' ? error.code : undefined;
  return typeof raw === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(raw) ? raw : 'probe_failed';
}
export function createPersonalSiwcClient({createChatGPT,encryption,stateDir,openBrowser}) {
  return createChatGPT({appName:'Cogentia',appId:'cogentia-siwc',redirectPort:1455,
    storageDir:join(stateDir,'connection'),credentialEncryption:encryption,sendHostId:true,
    ...(openBrowser?{openBrowser}:{})});
}
export async function openPersonalSiwcClient({sdkDir,stateDir,openBrowser}) {
  await privateDir(stateDir);
  const {createSupabaseClient}=await import('../../../../apps/platform/scripts/lib/config.js');
  const {createJhnVaultSecretLease}=await import('../../../../apps/platform/scripts/lib/vault-secret-lease.js');
  const encryption=await vaultEncryption(createJhnVaultSecretLease({client:createSupabaseClient()}));
  const {createChatGPT}=await import(pathToFileURL(resolve(sdkDir,'packages/local/dist/index.js')).href);
  return createPersonalSiwcClient({createChatGPT,encryption,stateDir,openBrowser});
}
export async function catalogProbe({ createChatGPT, encryption, stateDir, connect = false, log = console.log, client }) {
  client ??= createPersonalSiwcClient({createChatGPT,encryption,stateDir,openBrowser(url) {
      const target = new URL(url);
      if (target.origin !== 'https://auth.openai.com' || target.pathname !== '/api/accounts/authorize') throw Error('unexpected_authorization_origin');
      log('Ouvrez cette adresse dans votre navigateur, puis autorisez Cogentia :');
      log(target.href);
    }});
  let phase = 'session';
  try {
    let session = await client.getSession();
    if (session.error) throw session.error;
    if (connect && session.status === 'disconnected') {
      phase = 'sign_in';
      const profiles = await client.listProfiles();
      // Reuse a single existing/pending registration rather than create a duplicate.
      if (profiles.length > 1) throw Error('multiple_profiles_select_before_connecting');
      session = await client.signIn(profiles.length === 1 ? { profileId: profiles[0].id } : {});
    }
    const result = { status: session.status, sharing: session.sharing === true, phase, inference_requests: 0 };
    if (session.status !== 'connected' || !session.sharing) return result;
    phase = 'catalog';
    const models = await client.listModels({ signal: AbortSignal.timeout(30000) });
    return { ...result, phase, model_count: models.length, models: models.map(({slug, displayName}) => ({slug, displayName})) };
  } catch (error) {
    return { status: 'blocked', phase, code: safeError(error), ...(Number.isInteger(error?.status) ? {http_status: error.status} : {}), inference_requests: 0 };
  }
}

async function main() {
  const [mode, sdkDir, stateDir] = process.argv.slice(2);
  if (!['connect','catalog'].includes(mode) || !sdkDir || !stateDir) throw Error('invalid_probe_arguments');
  process.umask(0o077);
  await privateDir(stateDir);
  const {createSupabaseClient} = await import('../../../../apps/platform/scripts/lib/config.js');
  const {createJhnVaultSecretLease} = await import('../../../../apps/platform/scripts/lib/vault-secret-lease.js');
  const encryption = await vaultEncryption(createJhnVaultSecretLease({client:createSupabaseClient()}));
  const {createChatGPT} = await import(pathToFileURL(resolve(sdkDir, 'packages/local/dist/index.js')).href);
  const result = await catalogProbe({createChatGPT, encryption, stateDir, connect: mode === 'connect'});
  const observation = {...result, observed_at: new Date().toISOString()};
  const tmp = join(stateDir, `observation-${randomBytes(8).toString('hex')}.tmp`);
  await writeFile(tmp, JSON.stringify(observation, null, 2) + '\n', {mode:0o600, flag:'wx'});
  await rename(tmp, join(stateDir,'observation.json'));
  console.log(JSON.stringify(observation, null, 2));
  if (result.phase !== 'catalog' || result.status !== 'connected') process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(JSON.stringify({status:'blocked',code:safeError(error),inference_requests:0})); process.exitCode=1; });
}
