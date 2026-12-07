// Live NFL headlines, read inside the app. Articles are reduced to plain text and safe image
// URLs; nothing here produces an outbound link or injects provider HTML.
export const HEADLINES_URL='https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?limit=30';
const AVAILABILITY=/\b(injur\w*|questionable|doubtful|ruled out|out for|inactive|activated|IR|reserve|suspend\w*|concussion|limited|did not practice|DNP|return\w* to practice|placed on)\b/i;
const clean=(value,max=600)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
function httpsUrl(value,hosts){
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.username||url.password)return null;
    return hosts.some(host=>url.hostname===host||url.hostname.endsWith('.'+host))?url.href:null;
  }catch{return null;}
}
export function parseHeadlines(json){
  const articles=Array.isArray(json?.articles)?json.articles:[];
  const seen=new Set(),out=[];
  for(const article of articles){
    const headline=clean(article?.headline,240);
    if(!headline||article?.type==='Media')continue;
    const id=String(article.id??headline);
    if(seen.has(id))continue;seen.add(id);
    const description=clean(article.description);
    const teams=(Array.isArray(article.categories)?article.categories:[])
      .filter(c=>c?.type==='team'&&clean(c.description)).map(c=>clean(c.description,80));
    out.push({
      id,headline,description,
      published:Number.isFinite(Date.parse(article.published))?article.published:null,
      byline:clean(article.byline,120)||null,
      image:httpsUrl(article.images?.[0]?.url,['espncdn.com','espn.com']),
      imageCaption:clean(article.images?.[0]?.caption,200)||null,
      teams:[...new Set(teams)],
      availability:AVAILABILITY.test(`${headline} ${description}`),
      storyUrl:httpsUrl(article.links?.api?.news?.href??article.links?.api?.self?.href,['api.espn.com'])
    });
  }
  return out;
}
export function storyParagraphs(html,Parser=globalThis.DOMParser){
  if(typeof html!=='string'||!html.trim()||!Parser)return [];
  const doc=new Parser().parseFromString(html,'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,img,video,figure,aside').forEach(node=>node.remove());
  return [...doc.querySelectorAll('p,h2,h3,li')].map(node=>clean(node.textContent,4000)).filter(Boolean);
}
async function getJson(url,fetcher,timeout=12000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  try{
    const response=await fetcher(url,{signal:controller.signal,cache:'no-store'});
    if(!response.ok)throw Error(`ESPN returned ${response.status}.`);
    return await response.json();
  }finally{clearTimeout(timer);}
}
export async function fetchHeadlines(fetcher=fetch){return parseHeadlines(await getJson(HEADLINES_URL,fetcher));}
export async function fetchStory(article,fetcher=fetch,Parser=globalThis.DOMParser){
  if(!article?.storyUrl)return [];
  const json=await getJson(article.storyUrl,fetcher);
  const story=json?.headlines?.[0]?.story??json?.story??'';
  return storyParagraphs(story,Parser);
}
