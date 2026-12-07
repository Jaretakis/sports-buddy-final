import js from '@eslint/js';
import globals from 'globals';

// Classic browser scripts share top-level names across files (for example `esc` in app.js and
// `OddsCore` in market-core.js), which a per-file linter cannot follow, so `no-undef` is off there
// and stays on for ES modules, the backend, scripts and tests.
const classicScripts=['sports-buddy/src/**/*.js','sports-buddy/apps/basketball/**/*.js','sports-buddy/apps/tournament-lab/*.js','tournament-lab/*.js'];

export default [
  {ignores:['dist/**','**/node_modules/**','sports-buddy/data/**','supabase/functions/bracket-api/nfl-assets/**','supabase/functions/bracket-api/version.js']},
  js.configs.recommended,
  {
    files:['**/*.{js,mjs}'],
    languageOptions:{ecmaVersion:'latest',sourceType:'module',globals:{...globals.browser,...globals.node,Deno:'readonly'}},
    rules:{
      // Reported as annotations without failing the check.
      'no-unused-vars':'warn',
      'no-empty':'warn',
      // Input sanitizers deliberately match control characters.
      'no-control-regex':'off',
    },
  },
  // Top-level `let status` and `model` in classic scripts intentionally shadow browser built-ins.
  {files:classicScripts,languageOptions:{sourceType:'script'},rules:{'no-undef':'off','no-redeclare':['error',{builtinGlobals:false}],'no-global-assign':'off'}},
];
