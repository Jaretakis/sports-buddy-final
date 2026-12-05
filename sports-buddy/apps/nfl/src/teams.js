const entries=[
  ['ARI','Arizona','Cardinals','#b94358'],['ATL','Atlanta','Falcons','#ba3949'],['BAL','Baltimore','Ravens','#8572bd'],['BUF','Buffalo','Bills','#3b80be'],
  ['CAR','Carolina','Panthers','#429bbd'],['CHI','Chicago','Bears','#cd702e'],['CIN','Cincinnati','Bengals','#ed8742'],['CLE','Cleveland','Browns','#c9864c'],
  ['DAL','Dallas','Cowboys','#799bb5'],['DEN','Denver','Broncos','#df873f'],['DET','Detroit','Lions','#549ed0'],['GB','Green Bay','Packers','#749c65'],
  ['HOU','Houston','Texans','#bf5969'],['IND','Indianapolis','Colts','#5590cb'],['JAX','Jacksonville','Jaguars','#57a39d'],['KC','Kansas City','Chiefs','#cc4b52'],
  ['LA','Los Angeles','Rams','#d9bd50'],['LAC','Los Angeles','Chargers','#5ebee0'],['LV','Las Vegas','Raiders','#a5acb3'],['MIA','Miami','Dolphins','#5cb5b4'],
  ['MIN','Minnesota','Vikings','#9b83c6'],['NE','New England','Patriots','#8dabbc'],['NO','New Orleans','Saints','#b3a574'],['NYG','New York','Giants','#6796ca'],
  ['NYJ','New York','Jets','#639686'],['PHI','Philadelphia','Eagles','#75a99c'],['PIT','Pittsburgh','Steelers','#d7b94b'],['SEA','Seattle','Seahawks','#86b64a'],
  ['SF','San Francisco','49ers','#cf655f'],['TB','Tampa Bay','Buccaneers','#c86662'],['TEN','Tennessee','Titans','#659cc1'],['WAS','Washington','Commanders','#b89b54']
];
export const teams=Object.fromEntries(entries.map(([code,city,name,color])=>[code,{code,city,name,color,fullName:`${city} ${name}`} ]));
export function team(code){return teams[code]??{code,city:code,name:code,color:'#d3a342',fullName:code};}
