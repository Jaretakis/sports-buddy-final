/* DraftKings General Rules C.2, verified for standard two-way NFL game winners. */
(function(root){
  'use strict';
  const names={ARI:'Arizona Cardinals',ATL:'Atlanta Falcons',BAL:'Baltimore Ravens',BUF:'Buffalo Bills',CAR:'Carolina Panthers',CHI:'Chicago Bears',CIN:'Cincinnati Bengals',CLE:'Cleveland Browns',DAL:'Dallas Cowboys',DEN:'Denver Broncos',DET:'Detroit Lions',GB:'Green Bay Packers',HOU:'Houston Texans',IND:'Indianapolis Colts',JAX:'Jacksonville Jaguars',KC:'Kansas City Chiefs',LAC:'Los Angeles Chargers',LAR:'Los Angeles Rams',LV:'Las Vegas Raiders',MIA:'Miami Dolphins',MIN:'Minnesota Vikings',NE:'New England Patriots',NO:'New Orleans Saints',NYG:'New York Giants',NYJ:'New York Jets',PHI:'Philadelphia Eagles',PIT:'Pittsburgh Steelers',SEA:'Seattle Seahawks',SF:'San Francisco 49ers',TB:'Tampa Bay Buccaneers',TEN:'Tennessee Titans',WAS:'Washington Commanders'};
  const known=new Set(Object.values(names));
  const rule=Object.freeze({
    settlementRuleId:'draftkings-general-c2-nfl-h2h-20261206',
    settlementSource:'https://sportsbook.draftkings.com/help/general-betting-rules',
    settlementCheckedAt:'2026-12-06T00:00:00Z',
    settlementExpiresAt:'2027-01-05T00:00:00Z',
    tieSettlement:'push'
  });
  function applies(row) {
    return row.sport==='nfl' && row.source==='The Odds API' && row.bookKey==='draftkings' &&
      row.market==='h2h' && row.standardTwoTeamMoneyline===true && row.marketOutcomeCount===2 &&
      row.bundled===false && row.state==='pre' && row.line===null && !row.participant &&
      row.homeScore==null && row.awayScore==null && known.has(row.home) && known.has(row.away) && row.home!==row.away &&
      [row.home,row.away].includes(row.selection) && row.eventId && row.start && row.updated &&
      Object.entries(rule).every(([key,value])=>row[key]==null || row[key]===value);
  }
  function applyPolicies(quotes,now=Date.now()) {
    // Revalidate our own evidence from scratch, including when a retained pair has lost a leg.
    const rows=Array.isArray(quotes)?quotes.map(input=>{
      const row={...input};
      if(row.settlementRuleId===rule.settlementRuleId || row.settlementSource===rule.settlementSource){
        for(const [key,value] of Object.entries(rule))if(row[key]===value)delete row[key];
      }
      return row;
    }):[];
    if (!(now>=Date.parse(rule.settlementCheckedAt) && now<Date.parse(rule.settlementExpiresAt))) return rows;
    const groups=new Map();
    for (const row of rows) {
      if(row.market!=='h2h'||row.bookKey!=='draftkings')continue;
      const key=JSON.stringify([row.eventId,row.bookKey,row.updated]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(row);
    }
    for (const group of groups.values()) {
      if(group.length!==2 || !group.every(applies))continue;
      const [a,b]=group;
      if(a.home!==b.home || a.away!==b.away || a.start!==b.start || a.selection===b.selection)continue;
      for(const row of group)Object.assign(row,rule);
    }
    return rows;
  }
  const api={applyPolicies,teamName:code=>Object.hasOwn(names,code)?names[code]:code};
  root.NFLSettlement=api;
  if(typeof module==='object' && module.exports)module.exports=api;
})(globalThis);
