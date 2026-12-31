import type {CalendarBooking} from "./calendar/types.ts";
export type RecruiterOverviewData={total:number;newCandidates:number;openJobs:number;draftJobs:number;reminderTotal:number;updatedAt:string;reminders:{id:string;job_id:string;name:string;next_action:string;reminder_at:string}[]};
export function overviewInterviews(bookings:CalendarBooking[],now:number){
 return {pending:bookings.filter(b=>b.status==="pending").sort((a,b)=>a.starts_at.localeCompare(b.starts_at)),upcoming:bookings.filter(b=>b.status==="confirmed"&&Date.parse(b.ends_at)>now).sort((a,b)=>a.starts_at.localeCompare(b.starts_at))};
}
