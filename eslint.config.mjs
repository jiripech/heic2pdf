import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      '@next/next/no-img-element': 'off'
    }
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'dist/**',
    'public/sw.js',
    'next-env.d.ts',
    'playwright-report/**',
    'test-results/**'
  ])
]);

export default eslintConfig;
