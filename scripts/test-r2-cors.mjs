import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptsBrowser, applyLocalRule, localRule } from './r2-cors.mjs'

const site = 'http://127.0.0.1:5174'
const other = { id: 'existing', allowed: { origins: ['https://example.org'], methods: ['GET'] } }

test('the dashboard rule maps to the R2 API and leaves shared rules intact', () => {
  const shared = { allowed: { origins: [site, 'https://example.org'], methods: ['GET'] } }
  let state = { rules: [other, shared] }
  const replace = (policy) => {
    state = structuredClone(policy)
  }
  applyLocalRule(() => state, replace)
  assert.deepEqual(state.rules, [localRule, other, shared])
  assert.deepEqual(localRule.allowed.origins, [site])
  assert.deepEqual(localRule.allowed.methods, ['PUT', 'GET'])
  assert.equal(localRule.allowed.headers.includes('*'), false)
  assert.equal(localRule.maxAgeSeconds, 3600)
  applyLocalRule(() => state, replace)
  assert.deepEqual(state.rules, [localRule, other, shared])
})

test('an empty policy is allowed, a failed, ambiguous or changing read prevents writes', () => {
  let state = {}
  applyLocalRule(
    () => state,
    (value) => {
      state = value
    },
  )
  assert.deepEqual(state, { rules: [localRule] })
  for (const response of [null, [], { rules: null }, { success: false }, { rules: [null] }]) {
    let writes = 0
    assert.throws(() =>
      applyLocalRule(
        () => response,
        () => writes++,
      ),
    )
    assert.equal(writes, 0)
  }
  const reads = [{ rules: [] }, { rules: [other] }]
  assert.throws(() => applyLocalRule(() => reads.shift(), assert.fail), /changed/)
  assert.throws(
    () =>
      applyLocalRule(() => {
        throw new Error('Denied')
      }, assert.fail),
    /Denied/,
  )
  assert.throws(
    () =>
      applyLocalRule(
        () => ({ rules: [] }),
        () => {},
      ),
    /after saving/,
  )
})

test('preflight checks the exact origin, both methods and every required request header', async () => {
  const seen = []
  function respond(_url, request, overrides = {}) {
    assert.equal(request.method, 'OPTIONS')
    assert.equal(request.headers.Origin, site)
    assert.equal(request.redirect, 'error')
    assert.equal(request.headers.Authorization, undefined)
    seen.push(request.headers['Access-Control-Request-Method'])
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': site,
        'Access-Control-Allow-Methods': localRule.allowed.methods.join(', '),
        'Access-Control-Allow-Headers': localRule.allowed.headers.join(', '),
        ...overrides,
      },
    })
  }
  const url = 'https://example.invalid/probe'
  assert.equal(await acceptsBrowser(url, respond), true)
  assert.deepEqual(seen, ['PUT', 'GET'])
  for (const change of [
    { 'Access-Control-Allow-Origin': '*' },
    { 'Access-Control-Allow-Methods': 'PUT' },
    { 'Access-Control-Allow-Headers': 'Content-Type' },
  ]) {
    assert.equal(await acceptsBrowser(url, (u, r) => respond(u, r, change)), false)
  }
  assert.equal(await acceptsBrowser(url, () => new Response(null, { status: 403 })), false)
  await assert.rejects(
    acceptsBrowser(url, () => new Response(null, { status: 503 })),
    /503/,
  )
})
