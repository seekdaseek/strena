import { build } from 'esbuild';
await build({
  entryPoints: { giver: 'web/giver.js', claim: 'web/claim.js', selftest: 'web/selftest.js' },
  bundle: true, format: 'esm', outdir: 'public/app', minify: true, sourcemap: false, target: 'es2022', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis', STRENA_DEV_HOSTS: process.env.STRENA_DEV === '1' ? '["127.0.0.1:3961","127.0.0.1:3951","localhost:3951"]' : '[]' },
  inject: ['web/shim.js'],
  loader: { '.svg': 'dataurl' },
  logLevel: 'info',
});
