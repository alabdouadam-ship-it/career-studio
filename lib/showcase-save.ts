import {directoryBody,type DirectoryBody,type DirectoryEntry} from "./directory.ts";

/** Update only an already active link, using its known revision to reject stale edits. */
export async function syncSharedShowcase(row:DirectoryEntry|undefined,body:DirectoryBody,transport:typeof fetch=fetch){
 if(!row?.active||!row.external_enabled)return null;
 const reviewed=directoryBody.parse(body);
 const response=await transport("/api/directory",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"publish",id:row.id,revision:row.revision,jobId:null,body:reviewed,consent:true,externalConsent:true})});
 if(!response.ok)throw new Error(response.status===409?"share_conflict":"share_failed");
 const read=await transport("/api/directory?own=true",{cache:"no-store"});
 if(!read.ok)throw new Error("share_failed");
 const data=await read.json();
 const saved=(data.items as DirectoryEntry[]).find(item=>item.id===row.id);
 if(!saved)throw new Error("share_failed");
 return saved;
}
