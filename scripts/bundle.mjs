#!/usr/bin/env node
/**
 * Bundle the host and client halves with esbuild.
 *
 * The client half must be a CJS module wrapped in the DSH module-loader call so
 * the web client can materialize it as one lazy module row. React, Cordis, and
 * the slot registry stay external because the shell already provides them.
 */
const SOURCES = [
  process.env.DSH_ESBUILD,
  'esbuild',
].filter((value) => typeof value === 'string' && value !== '')

/** Absolute Windows paths are not valid ESM specifiers; make them file URLs. */
const asSpecifier = (value) =>
  /^[a-zA-Z]:[\\/]/.test(value) ? new URL(`file:///${value.replace(/\\/g, '/')}`).href : value

let esbuild
for (const source of SOURCES) {
  try {
    esbuild = await import(asSpecifier(source))
    break
  } catch {
    // try the next candidate
  }
}
if (esbuild === undefined) {
  throw new Error(`cannot resolve esbuild; tried: ${SOURCES.join(', ')}`)
}

const mode = process.argv[2]

if (mode === 'host') {
  await esbuild.build({
    entryPoints: ['src/index.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: 'lib/index.js',
    packages: 'external',
    sourcemap: false,
    logLevel: 'info',
  })
} else if (mode === 'client') {
  await esbuild.build({
    entryPoints: ['src/client/index.ts'],
    bundle: true,
    format: 'cjs',
    target: 'es2022',
    outfile: 'lib/client.js',
    jsx: 'automatic',
    loader: { '.css': 'text' },
    external: [
      'react',
      'react/jsx-runtime',
      'react-dom',
      '@deepseek-ai/cordis',
      '@deepseek-ai/dsh-client-connection',
      '@deepseek-ai/dsh-client-connection/client',
      '@deepseek-ai/dsh-client-ui-slots',
      '@deepseek-ai/dsh-client-ui-sidebar',
      '@deepseek-ai/dsh-client-ui-sidebar/client',
      '@deepseek-ai/dsh-client-ui-layout',
      '@deepseek-ai/dsh-client-ui-layout/client',
      '@deepseek-ai/dsh-client-locale',
      '@deepseek-ai/dsh-client-locale/client',
    ],
    banner: {
      js: 'window.__ModuleLoader__.load({id:"dsh-novel-panel",factory:(require)=>{var module={exports:{}};var exports=module.exports;',
    },
    footer: { js: 'return module.exports;}});' },
    sourcemap: false,
    logLevel: 'info',
  })
} else {
  throw new Error('usage: bundle.mjs <host|client>')
}
