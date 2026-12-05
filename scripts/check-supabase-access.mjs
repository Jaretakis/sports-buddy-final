// Report permission status only. Never print token values or API response bodies.
const ref=process.env.SUPABASE_PROJECT_REF;
const token=process.env.SUPABASE_ACCESS_TOKEN;
if(!ref||!token)throw Error('Supabase deployment settings are missing.');
const checks=[
  ['Project Settings: Read',`/v1/projects/${ref}`],
  ['API Keys: Read (and API Key Secrets: Read for CLI linking)',`/v1/projects/${ref}/api-keys?reveal=false`]
];
for(const [permission,path] of checks){
  const response=await fetch('https://api.supabase.com'+path,{headers:{Authorization:'Bearer '+token}});
  await response.body?.cancel();
  console.log(`${permission}: HTTP ${response.status}`);
  if(!response.ok)throw Error(`Supabase token cannot access this project. Check project scope and ${permission}.`);
}
