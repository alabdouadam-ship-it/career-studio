import type {Metadata} from "next";

/** Use only the shared introduction, never private profile data or experience titles. */
export function publicationPreviewMetadata(body:{title:string;displayName:string;summary:string}):Metadata{
 const title=body.title.trim();
 const summary=body.summary.replace(/\s+/g," ").trim();
 const introduction=summary||[body.displayName.trim(),title].filter(Boolean).join(" — ");
 const description=introduction.length>300?introduction.slice(0,297).trimEnd()+"…":introduction;
 return {
  title:{absolute:title},description,
  robots:{index:false,follow:false},
  openGraph:{title,description,siteName:"Career Studio",type:"website"},
  twitter:{card:"summary",title,description},
 };
}
