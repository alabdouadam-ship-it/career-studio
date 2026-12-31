import test from "node:test";
import assert from "node:assert/strict";
import {prepareDirectoryProfile,directoryBody,directoryMutation,emptyDirectoryBody,profileSuggestions,directoryText} from "../lib/directory.ts";

test("showcase licence is a reviewable copy and can be hidden independently",()=>{
 const source={...EMPTY_DATA,profile:{...EMPTY_DATA.profile,name:"Ada",title:"Developer",drivingLicense:"B"}};
 const draft=prepareDirectoryProfile(source);
 assert.equal(draft.drivingLicense,"B");
 assert.equal(directoryBody.parse(draft).drivingLicense,"B");
 const hidden=directoryBody.parse({...draft,drivingLicense:""});
 assert.doesNotMatch(directoryText(hidden),/Permis/);
 assert.equal(source.profile.drivingLicense,"B");
 assert.equal(directoryBody.safeParse({...draft,drivingLicense:"x".repeat(81)}).success,false);
});
import {EMPTY_DATA} from "../lib/career/types.ts";
const body={...emptyDirectoryBody,title:"Developer",displayName:"Alias"};
test("publication requires explicit consent and only reviewed fields",()=>{
 const p={action:"publish",id:"11111111-1111-4111-8111-111111111111",revision:0,jobId:null,body,consent:true,externalConsent:true};
 assert.ok(directoryMutation.safeParse(p).success);
 assert.equal(directoryMutation.safeParse({...p,externalConsent:undefined}).success,false);
 assert.equal(directoryMutation.safeParse({...p,consent:false}).success,false);
 assert.equal(directoryMutation.safeParse({...p,body:{...body,importedText:"secret"}}).success,false);
 assert.equal(directoryBody.safeParse({...body,website:"javascript:alert(1)"}).success,false);
 assert.equal(directoryBody.safeParse({...body,contactEmail:"invalid"}).success,false);
 assert.equal(directoryBody.safeParse({...body,sections:[{heading:"Experience",text:"Text",notes:"private"}]}).success,false);
 assert.equal(directoryBody.safeParse({...body,attachment:{kind:"cv",token:"invalid"}}).success,false);
});
test("suggestions exclude private notes, imports, identifiers and disabled records",()=>{
 const rows=profileSuggestions({...EMPTY_DATA,importedText:"SECRET_IMPORT",profile:{...EMPTY_DATA.profile,email:"SECRET_EMAIL"},experiences:[{id:"secret-id",role:"Engineer",company:"Employer",location:"Paris",startDate:"2020",endDate:"2022",current:false,description:"Built software",notes:"SECRET_NOTES"},{id:"hidden",role:"SECRET_ROLE",company:"",location:"",startDate:"",endDate:"",current:true,description:"hidden",showOnCv:false}],credentials:[{id:"c",name:"Diploma",issuer:"School",type:"diploma",issueDate:"2020",expiryDate:"",credentialId:"SECRET_ID",url:"SECRET_URL"}],hobbies:[{id:"h",name:"SECRET_HOBBY",details:"private",showOnCv:false}]});
 assert.equal(rows.length,2);assert.doesNotMatch(JSON.stringify(rows),/SECRET|secret-id/);assert.match(JSON.stringify(rows),/Built software/);
});
test("default publication exposes no contacts, attachment or section",()=>{
 assert.equal(emptyDirectoryBody.contactEmail,"");assert.equal(emptyDirectoryBody.website,"");assert.equal(emptyDirectoryBody.attachment,null);assert.deepEqual(emptyDirectoryBody.sections,[]);
 assert.equal(directoryText(body),"Developer\n\nAlias");
});

test("prepared profile fills identity but never exposes contact details",()=>{
 const source={...EMPTY_DATA,profile:{...EMPTY_DATA.profile,name:"Adam",title:"Engineer",location:"Paris",summary:"My career",email:"private@example.com",phone:"secret"},skills:[{id:"1",name:"Python",category:"Programming"}]};
 const draft=prepareDirectoryProfile(source);
 assert.equal(draft.displayName,"Adam");assert.equal(draft.title,"Engineer");assert.equal(draft.location,"Paris");assert.equal(draft.summary,"My career");
 assert.equal(draft.contactEmail,"");assert.equal(draft.attachment,null);assert.equal(draft.sections[0].items?.[0].heading,"Python");assert.doesNotMatch(JSON.stringify(draft),/private@example|secret/);
});

test("prepared profile preserves individual skills and separates sections",()=>{
 const draft=prepareDirectoryProfile({...EMPTY_DATA,skills:Array.from({length:107},(_,i)=>({id:String(i),name:"Skill "+i,category:"Tech"})),education:[{id:"e",qualification:"Degree",institution:"School",location:"",startDate:"",endDate:"",details:""}]});
 assert.equal(draft.sections.length,2);assert.equal(draft.sections[1].items?.length,107);
 assert.match(directoryText(draft),/Skill 106/);
 assert.ok(directoryBody.safeParse({...draft,title:"Engineer",displayName:"Alias"}).success);
});

test("profile preparation keeps experience details and offers every hobby",()=>{
 const draft=prepareDirectoryProfile({...EMPTY_DATA,experiences:[{id:"e",role:"Engineer",company:"Example",location:"Paris",startDate:"2020",endDate:"2024",current:false,description:"Delivery",skills:["Python"],notes:"SECRET"}],hobbies:[{id:"h",name:"Music",details:"Piano",showOnCv:false}]});
 const item=draft.sections[0].items![0];assert.equal(item.company,"Example");assert.equal(item.startDate,"2020");assert.deepEqual(item.skills,["Python"]);assert.doesNotMatch(JSON.stringify(item),/SECRET/);assert.equal(draft.sections[1].items![0].heading,"Music");assert.match(directoryText(draft),/Paris/);
});

test("optional compensation rejects reversed ranges and hidden salary leaves no text",()=>{
 const salary={mode:"range",amount:40000,maximum:50000,currency:"EUR",period:"year",basis:"gross"};
 assert.ok(directoryBody.safeParse({...body,compensation:salary}).success);
 assert.equal(directoryBody.safeParse({...body,compensation:{...salary,maximum:30000}}).success,false);
 assert.equal(directoryBody.safeParse({...body,compensation:{...salary,amount:-1}}).success,false);
 assert.match(directoryText({...body,compensation:{mode:"fixed",amount:42000,currency:"EUR",period:"year",basis:"gross"}}),/42000 EUR/);
 assert.doesNotMatch(directoryText({...body,compensation:null}),/42000|EUR/);
});

test("public contacts remain optional and reject unsafe or misleading links",()=>{
 const legacy={...body};delete legacy.contactPhone;delete legacy.linkedin;
 assert.ok(directoryBody.safeParse(legacy).success);
 assert.ok(directoryBody.safeParse({...body,contactPhone:"+33 (0)6 12 34 56 78",linkedin:"https://www.linkedin.com/in/example"}).success);
 for(const linkedin of ["not a URL","javascript:alert(1)","https://linkedin.com.evil.example/in/test","https://linkedin.com@evil.example/","http://linkedin.com/in/test"]){assert.equal(directoryBody.safeParse({...body,linkedin}).success,false);}
 for(const contactPhone of ["not a phone","123", "12345\nInjected"]){assert.equal(directoryBody.safeParse({...body,contactPhone}).success,false);}
 assert.equal(prepareDirectoryProfile(EMPTY_DATA).contactPhone,"");assert.equal(prepareDirectoryProfile(EMPTY_DATA).linkedin,"");
});
