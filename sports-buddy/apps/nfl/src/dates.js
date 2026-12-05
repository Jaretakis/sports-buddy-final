export function validEvidenceDate(value){
  if(typeof value!=='string')return false;
  const match=/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/.exec(value);
  if(!match||!Number.isFinite(Date.parse(value)))return false;
  const calendar=new Date(`${match[1]}T12:00:00Z`);
  if(calendar.toISOString().slice(0,10)!==match[1])return false;
  return !match[2]||(Number(match[2])<24&&Number(match[3])<60&&Number(match[4])<60);
}
export function formatDateLabel(value,timeZone){
  if(!value)return 'Date unavailable';
  const calendarOnly=/^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Date(calendarOnly?`${value}T12:00:00Z`:value).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',...(calendarOnly?{timeZone:'UTC'}:timeZone?{timeZone}: {})});
}
