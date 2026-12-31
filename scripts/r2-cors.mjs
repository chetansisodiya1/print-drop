// Only the one-time setup command calls the Cloudflare CLI. No S3 secret is needed here.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const origin = 'http://127.0.0.1:5174'
const [policy] = JSON.parse(readFileSync(new URL('../docs/r2-local-cors.json', import.meta.url)))
export const localRule = {
  allowed: {
    origins: policy.AllowedOrigins,
    methods: policy.AllowedMethods,
    headers: policy.AllowedHeaders,
  },
  exposeHeaders: policy.ExposeHeaders,
  maxAgeSeconds: policy.MaxAgeSeconds,
}
if (
  !isDeepStrictEqual(localRule.allowed.origins, [origin]) ||
  !isDeepStrictEqual(localRule.allowed.methods, ['PUT', 'GET']) ||
  JSON.stringify(localRule).includes('*')
)
  throw new Error('Unexpected local CORS rule. Check docs/r2-local-cors.json.')

function readRules(read) {
  const data = read()
  if (
    !data ||
    Array.isArray(data) ||
    typeof data !== 'object' ||
    Object.keys(data).some((key) => key !== 'rules') ||
    ('rules' in data && !Array.isArray(data.rules))
  ) {
    throw new Error('Unexpected Cloudflare response. Cannot safely read the current rules.')
  }
  return data.rules ?? []
}

// The API replaces the whole policy. Never infer an empty policy from a failed read.
export function applyLocalRule(read, replace) {
  const current = readRules(read)
  const coversLocal = current.some(
    ({ allowed, exposeHeaders }) =>
      allowed.origins.includes(origin) &&
      localRule.allowed.methods.every((method) => allowed.methods.includes(method)) &&
      localRule.allowed.headers.every((name) =>
        allowed.headers?.some((h) => h.toLowerCase() === name.toLowerCase()),
      ) &&
      localRule.exposeHeaders.every((name) =>
        exposeHeaders?.some((h) => h.toLowerCase() === name.toLowerCase()),
      ),
  )
  // Refresh an existing policy only after a failed preflight. Never broaden a shared rule.
  const rules = coversLocal ? current : [localRule, ...current]
  if (rules.length > 100 || !isDeepStrictEqual(current, readRules(read))) {
    throw new Error('CORS rules changed or the rule limit was reached. No update sent.')
  }
  replace({ rules })
  if (!isDeepStrictEqual(rules, readRules(read))) {
    throw new Error('Cloudflare returned different rules after saving. Review the bucket settings.')
  }
}

const requests = {
  PUT: ['cache-control', 'content-disposition', 'content-type', 'if-none-match'],
  GET: ['cache-control', 'pragma', 'range'],
}
export async function acceptsBrowser(url, send = fetch) {
  for (const [method, headers] of Object.entries(requests)) {
    const result = await send(url, {
      method: 'OPTIONS',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': method,
        'Access-Control-Request-Headers': headers.join(','),
      },
    })
    await result.body?.cancel()
    if (result.status === 403) return false
    if (!result.ok)
      throw new Error(`R2 preflight returned HTTP ${result.status}. Check the endpoint.`)
    const tokens = (key) =>
      (result.headers.get(key) ?? '')
        .toLowerCase()
        .split(',')
        .map((s) => s.trim())
    if (
      result.headers.get('access-control-allow-origin') !== origin ||
      !tokens('access-control-allow-methods').includes(method.toLowerCase()) ||
      !headers.every((name) => tokens('access-control-allow-headers').includes(name))
    )
      return false
  }
  return true
}

async function main() {
  const { S3_ENDPOINT: endpoint, S3_BUCKET: bucket, CLOUDFLARE_ACCOUNT_ID: account } = process.env
  const match = /^https:\/\/([a-f0-9]{32})(?:\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$/.exec(
    endpoint,
  )
  if (!match || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket ?? '')) {
    throw new Error('Check the R2 endpoint and bucket in .local/r2.env.')
  }
  const ready = () => acceptsBrowser(`${endpoint}/${bucket}/documents/${randomUUID()}`)
  if (await ready()) return
  if (process.argv[2] === 'probe') {
    process.exitCode = 2
    return
  }
  if (process.argv[2] !== 'apply' || account !== match[1]) throw new Error('R2 account mismatch.')
  function cf(action, ...options) {
    const result = spawnSync(
      resolve('node_modules/.bin/cf'),
      [
        'r2',
        'buckets',
        'cors',
        action,
        bucket,
        '--cf-r2-jurisdiction',
        match[2] ?? 'default',
        ...options,
      ],
      { encoding: 'utf8', timeout: 30_000 },
    )
    if (result.status !== 0) {
      throw new Error(`Cloudflare CORS ${action} failed. Check the account and R2 Edit permission.`)
    }
    return result.stdout
  }
  applyLocalRule(
    () => JSON.parse(cf('get')),
    (body) => cf('replace', '--body', JSON.stringify(body), '--force'),
  )
  console.log(
    'Cloudflare confirmed the saved rules. Waiting for the browser permission to take effect.',
  )
  for (let attempt = 0; attempt < 7; attempt++) {
    if (attempt) await delay(5000)
    if (await ready()) return
  }
  throw new Error(
    'R2 still rejects preflight. Run ./scripts/check-storage.sh --r2 for the Cloudflare Ray ID.',
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof SyntaxError ? 'Unexpected Cloudflare CORS data.' : error.message)
    process.exitCode = 1
  })
}
