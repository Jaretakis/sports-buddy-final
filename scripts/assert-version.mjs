const response=await fetch(process.env.API_BASE_URL.replace(/\/$/,'')+'/api/version');
if(!response.ok)throw Error('Backend version request failed.');
const data=await response.json();
if(data.commit!==process.env.GITHUB_SHA)throw Error('Backend is not running the release commit.');
console.log('Backend release commit verified.');
