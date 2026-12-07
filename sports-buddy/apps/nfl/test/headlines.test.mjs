import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {parseHeadlines,storyParagraphs,HEADLINES_URL} from '../src/headlines.js';

const feed={articles:[
  {id:111,headline:'Bills list Allen as questionable with ankle injury',description:'Josh Allen was limited Friday.',published:'2026-12-05T18:00:00Z',byline:'Staff',
    images:[{url:'https://a.espncdn.com/photo/allen.jpg',caption:'Josh Allen'}],
    categories:[{type:'team',description:'Buffalo Bills',teamId:2},{type:'athlete',description:'Josh Allen'}],
    links:{web:{href:'https://www.espn.com/nfl/story/_/id/111'},api:{news:{href:'https://content.core.api.espn.com/v1/sports/news/111'}}}},
  {id:222,headline:'Power rankings',description:'Week 14 order.',published:'2026-12-04T12:00:00Z',
    images:[{url:'javascript:alert(1)'}],categories:[],links:{api:{news:{href:'https://evil.example.com/story'}}}},
  {headline:'',description:'No headline is dropped'},
  {id:333,type:'Media',headline:'Video only',published:'2026-12-04T12:00:00Z',links:{}}
]};

test('ESPN news is reduced to safe in-app article cards',()=>{
  const items=parseHeadlines(feed);
  assert.equal(items.length,2,"empty headlines and video-only items are dropped");
  const [first,second]=items;
  assert.equal(first.id,'111');
  assert.equal(first.headline,'Bills list Allen as questionable with ankle injury');
  assert.deepEqual(first.teams,['Buffalo Bills']);
  assert.equal(first.image,'https://a.espncdn.com/photo/allen.jpg');
  assert.equal(first.availability,true);
  assert.equal(first.storyUrl,'https://content.core.api.espn.com/v1/sports/news/111');
  assert.equal('web' in first,false,'cards never carry an outbound article link');
  assert.equal(second.image,null);
  assert.equal(second.storyUrl,null,'only ESPN API hosts are fetched for full stories');
  assert.equal(second.availability,false);
  assert.match(HEADLINES_URL,/^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/football\/nfl\/news/);
  assert.deepEqual(parseHeadlines(null),[]);
});

test('full stories become plain paragraphs with markup and scripts removed',()=>{
  const {window}=new JSDOM('');
  const html='<p>First <a href="https://x.com">linked</a> line.</p><script>alert(1)</script><p>  </p><h2>Section</h2><p>Second &amp; last.</p><img src=x onerror=alert(1)>';
  assert.deepEqual(storyParagraphs(html,window.DOMParser),['First linked line.','Section','Second & last.']);
  assert.deepEqual(storyParagraphs('',window.DOMParser),[]);
});
