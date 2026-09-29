import type { Metadata } from "next";
import { readInvitation } from "@/app/actions/calendar";
import { RecruiterCalendar } from "@/components/recruiter-calendar";

export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Entretien · Interview",robots:{index:false,follow:false,nocache:true},referrer:"no-referrer"};
export default async function BookingPage({params}:{params:Promise<{token:string}>}) {
  const {token}=await params;const result=await readInvitation(token);
  if(!result.ok)return <main className="public-cv-unavailable"><h1>Invitation indisponible / Invitation unavailable</h1><p>Vérifiez votre lien ou réessayez plus tard. Contactez la personne qui vous l’a transmis.</p><p lang="en">Check the link or try again later. Contact the person who sent it to you.</p></main>;
  return <RecruiterCalendar token={token} initial={result.data}/>;
}
