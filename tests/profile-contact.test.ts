import test from "node:test";
import assert from "node:assert/strict";
import {profileContactInput,profileContactSettings} from "../lib/profile-contact.ts";
const input={token:"a".repeat(64),action:"message",name:"Alice",company:"",email:"alice@example.com",message:"Bonjour",consent:true};
test("anonymous message needs name email message and explicit consent",()=>{assert.ok(profileContactInput.safeParse(input).success);for(const changes of [{name:" "},{email:"bad"},{message:" "},{consent:false},{website:"bot"},{token:"bad"}])assert.equal(profileContactInput.safeParse({...input,...changes}).success,false);});
test("booking requires company and accepts empty message",()=>{assert.ok(profileContactInput.safeParse({...input,action:"booking",company:"Company",message:""}).success);assert.equal(profileContactInput.safeParse({...input,action:"booking"}).success,false);});
test("contact settings only accept explicit owner operations",()=>{assert.equal(profileContactSettings.safeParse({action:"save",profile:"bad",enabled:true,invitation:null}).success,false);assert.equal(profileContactSettings.safeParse({...input,action:"save"}).success,false);});
