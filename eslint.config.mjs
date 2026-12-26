import next from 'eslint-config-next/core-web-vitals';

const config = [
  ...next,
  {ignores:['.next*/**']},
  {
    files:['**/*.{js,jsx,mjs,ts,tsx}'],
    rules: {
      // Owner billing and custom-host navigation use full page loads to refresh session state.
      '@next/next/no-html-link-for-pages':'off',
      'react-hooks/set-state-in-effect':'warn',
      'react-hooks/purity':'warn'
    }
  }
];
export default config;
