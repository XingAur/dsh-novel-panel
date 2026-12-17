#!/usr/bin/env node
/**
 * Smoke-test the built client bundle without a browser.
 *
 * Verifies module evaluation, __ModuleLoader__.load id match, and slot
 * registration for both `main` and `sidebar.panellist`.
 */
import { readFileSync } from 'node:fs'

const BUNDLE = new URL('../lib/client.js', import.meta.url)

function stubRequire(id) {
  if (id === 'react') {
    return {
      forwardRef: fn => fn,
      Component: class { constructor(props) { this.props = props } },
      useState: value => [typeof value === 'function' ? value() : value, () => {}],
      useEffect: () => {},
      useCallback: fn => fn,
      useMemo: fn => fn(),
      useRef: value => ({ current: value }),
      createElement: () => null,
    }
  }
  if (id === 'react/jsx-runtime') {
    return { jsx: () => null, jsxs: () => null, Fragment: Symbol('Fragment') }
  }
  return new Proxy({}, { get: () => () => null })
}

const code = readFileSync(BUNDLE, 'utf8')
let exported
let loadedId = ''
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory }) {
      if (typeof id !== 'string' || id === '') throw new Error('module id missing')
      loadedId = id
      exported = factory(stubRequire)
    },
  },
}

// eslint-disable-next-line no-eval
eval(code)

if (loadedId !== 'dsh-novel-panel') {
  throw new Error(`unexpected module id: ${loadedId}`)
}
if (exported === undefined) throw new Error('bundle did not call __ModuleLoader__.load')
if (typeof exported.apply !== 'function') throw new Error('bundle does not export apply()')

const calls = []
const ctx = {
  effect(fn) { calls.push('effect'); const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
  connection: {
    rpc: {
      call: async () => ({ ok: true, value: {} }),
    },
  },
  locale: {
    register: ns => { calls.push(`locale:${ns}`) },
    bind: () => key => key,
    subscribe: () => () => {},
  },
  slots: {
    inject(name, factory) {
      calls.push(`inject:${name}`)
      const produced = factory()
      if (produced !== null && typeof produced === 'object' && typeof produced.next === 'function') produced.next()
      return () => {}
    },
    register(options) {
      const slot = options?.name ?? '?'
      const key = options?.key ?? options?.id ?? ''
      calls.push(`register:${slot}${key === '' ? '' : `:${key}`}`)
      return () => {}
    },
  },
}

exported.apply(ctx)

const missing = [
  'register:main:novel',
  'register:sidebar.panellist:novel',
].filter(expected => !calls.includes(expected))
if (missing.length > 0) {
  throw new Error(`client did not register: ${missing.join(', ')}\nactual: ${calls.join(' | ')}`)
}

console.log(`client bundle OK — ${calls.join(' | ')}`)
