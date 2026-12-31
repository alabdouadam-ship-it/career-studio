import {fromLocalInput,toLocalInput} from "./types.ts";
/** Preserve elapsed duration when the start moves, including across months/DST. */
export function shiftCalendarEnd(start:string,end:string,nextStart:string,fallbackMinutes=30){
 try{const next=Date.parse(fromLocalInput(nextStart));let duration=fallbackMinutes*60000;try{const old=Date.parse(fromLocalInput(end))-Date.parse(fromLocalInput(start));if(old>0&&old<=86400000)duration=old;}catch{}return toLocalInput(new Date(next+duration).toISOString());}catch{return end;}
}
