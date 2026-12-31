import test from 'node:test';
import assert from 'node:assert/strict';
import {jobPublicationChanged,candidateDirectoryQuery,literalCandidateSearch,recruiterJobAIContext,emptyRecruiterDossier,recruiterRecoverySchema,jobSchema,dossierSchema,matchFingerprint,type RecruiterJob} from '../lib/recruiter.ts';
import {runAI,AIError,type AIConfig} from '../lib/ai/engine.ts';
const job:RecruiterJob={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',revision:1,title:'Engineer',company:'Example',location:'Paris',description:'Python applications',criteria:'Python required',status:'open'};
test('recruiter validation requires a job and authorized CV with coherent interview dates',()=>{
 assert.ok(jobSchema.safeParse(job).success);
 assert.equal(jobSchema.safeParse({...job,title:''}).success,false);
 const c={id:job.id,revision:0,job_id:job.id,name:'Reference A',email:'',cv_text:'I developed Python applications for five years.',notes:'',status:'new',authorized:true,interview_start:null,interview_end:null,report:null};
 assert.ok(dossierSchema.safeParse(c).success);
 assert.equal(dossierSchema.safeParse({...c,authorized:false}).success,false);
 assert.equal(dossierSchema.safeParse({...c,interview_start:'2026-10-03T14:00:00Z',interview_end:'2026-10-03T13:00:00Z'}).success,false);
});
test('matching becomes stale for changed job criteria or CV, not candidate workflow notes',async()=>{
 const fingerprint=await matchFingerprint(job,'Python');
 assert.equal(fingerprint,await matchFingerprint({...job,status:'closed'},'Python'));
 assert.notEqual(fingerprint,await matchFingerprint({...job,criteria:'Java'},'Python'));
 assert.notEqual(fingerprint,await matchFingerprint(job,'Java'));
});
test('recruiter matching rejects fabricated supporting evidence',async()=>{
 const config:AIConfig={provider:'gemini',model:'test',apiKey:'fake',maxTokens:1000,timeoutMs:1000};
 const input={task:'recruiter_match_cv' as const,context:JSON.stringify({cv:'I developed Python applications.'})};
 const report={score:70,summary:'Documented coverage only',criteria:[{criterion:'Python',status:'supported',evidence:'I developed Python applications.',explanation:'Relevant evidence'}],questions:[]};
 const reply=()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(report)}]}}]});
 assert.equal(JSON.parse((await runAI(input,config,async()=>reply())).text).score,70);
 report.criteria[0].evidence='I managed 100 engineers.';
 await assert.rejects(runAI(input,config,async()=>reply()),AIError);
});

test('recovery allows incomplete drafts but refuses malformed and cross-job records',()=>{
 assert.ok(recruiterRecoverySchema.safeParse({job:{...job,title:'',company:''},candidate:null}).success);
 assert.equal(recruiterRecoverySchema.safeParse({job:{title:42},candidate:null}).success,false);
 const candidate={id:job.id,revision:0,job_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'',email:'',cv_text:'',notes:'',status:'new',authorized:true,interview_start:null,interview_end:null,report:null};
 assert.equal(recruiterRecoverySchema.safeParse({job,candidate}).success,false);
 assert.ok(recruiterRecoverySchema.safeParse({job,candidate:{...candidate,job_id:job.id}}).success);
});

test('new candidate draft belongs to chosen job and requires review before saving',()=>{
 const draft=emptyRecruiterDossier(job.id);
 assert.equal(draft.job_id,job.id);
 assert.equal(draft.revision,0);
 assert.equal(draft.report,null);
 assert.notEqual(draft.id,emptyRecruiterDossier(job.id).id);
 assert.equal(dossierSchema.safeParse(draft).success,false);
 assert.ok(recruiterRecoverySchema.safeParse({job,candidate:draft}).success);
});

test('job AI accepts criteria-only requirements and excludes workflow metadata',()=>{
 assert.equal(recruiterJobAIContext({...job,title:''}),null);
 assert.equal(recruiterJobAIContext({...job,description:'',criteria:''}),null);
 const context=recruiterJobAIContext({...job,description:''});
 assert.ok(context);assert.equal(JSON.parse(context).criteria,job.criteria);
 assert.equal(context,recruiterJobAIContext({...job,description:'',revision:9,status:'closed'}));
});
test('job drafting produces a reviewable proposal and surfaces provider errors',async()=>{
 const config:AIConfig={provider:'gemini',model:'test',apiKey:'fake',maxTokens:1000,timeoutMs:1000};
 const input={task:'recruiter_draft_job' as const,context:recruiterJobAIContext(job)!};
 const proposal={description:'Build Python applications',criteria:'Python required',confirmations:['Contract type?']};
 const response=await runAI(input,config,async()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(proposal)}]}}]}));
 assert.deepEqual(JSON.parse(response.text),proposal);
 await assert.rejects(runAI(input,config,async()=>Response.json({error:{message:'Invalid key'}},{status:403})),AIError);
});

test('candidate directory validates filters and treats SQL wildcard characters literally',()=>{
 assert.deepEqual(candidateDirectoryQuery.parse({}),{search:'',status:'all',job:'all',offset:0});
 assert.equal(candidateDirectoryQuery.parse({search:' Ada ',status:'interview',job:job.id,offset:'50'}).offset,50);
 for(const input of [{status:'admin'},{job:'other'},{offset:-1},{offset:1.5},{search:'x'.repeat(201)}])assert.equal(candidateDirectoryQuery.safeParse(input).success,false);
 assert.equal(literalCandidateSearch('50%_'),'%50\\%\\_%');
});

test('shared job update indicator compares published content, not private workflow state',()=>{
 assert.equal(jobPublicationChanged(job,{...job,revision:9,status:'closed'}),false);
 for(const field of ['title','company','location','description','criteria'] as const)assert.equal(jobPublicationChanged(job,{...job,[field]:'changed'}),true);
});

import {overviewInterviews} from "../lib/recruiter-overview.ts";
import type {CalendarBooking} from "../lib/calendar/types.ts";
test("recruiter overview keeps past pending requests actionable, ongoing interviews visible and cancelled interviews out",()=>{
 const base={id:"x",slot_id:null,starts_at:"2026-10-04T10:00:00Z",ends_at:"2026-10-04T11:00:00Z",person:"Test",company:"Test",email:"",job_title:"",offer_url:"",details:"",revision:1,history:[]};
 const rows:CalendarBooking[]=[{...base,id:"past",status:"pending"},{...base,id:"cancelled",status:"cancelled",ends_at:"2026-10-04T14:00:00Z"},{...base,id:"ongoing",status:"confirmed",ends_at:"2026-10-04T13:00:00Z"},{...base,id:"finished",status:"confirmed"},{...base,id:"future",status:"confirmed",starts_at:"2026-10-05T10:00:00Z",ends_at:"2026-10-05T11:00:00Z"}];
 const result=overviewInterviews(rows,Date.parse("2026-10-04T12:00:00Z"));
 assert.deepEqual(result.pending.map(r=>r.id),["past"]);
 assert.deepEqual(result.upcoming.map(r=>r.id),["ongoing","future"]);
 assert.deepEqual(overviewInterviews([],0),{pending:[],upcoming:[]});
});
