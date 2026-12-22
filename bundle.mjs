import { build } from 'esbuild'
await build({
  entryPoints: ['src/app.tsx'],
  bundle: true,
  outfile: 'ui/app.js',
  minify: true,
  jsxFactory: 'h',
  jsxFragment: 'Fragment',
  define: {
    'process.env.NODE_ENV': '"production"',
    __VUE_OPTIONS_API__: 'false',
    __VUE_PROD_DEVTOOLS__: 'false',
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
  },
})
