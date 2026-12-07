import { build } from 'esbuild';
await build({
  entryPoints: { giver: 'web/giver.js', claim: 'web/claim.js' },
  bundle: true, format: 'esm', outdir: 'public/app', minify: true, sourcemap: false, target: 'es2022', platform: 'browser',
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  inject: ['web/shim.js'],
  loader: { '.svg': 'dataurl' },
  logLevel: 'info',
});
