import {configureOddsSecret} from './lib/odds-secret.mjs';
await configureOddsSecret({key:process.env.ODDS_API_KEY,projectRef:process.env.SUPABASE_PROJECT_REF,accessToken:process.env.SUPABASE_ACCESS_TOKEN});
console.log('Protected odds provider secret configured. No value was logged.');
