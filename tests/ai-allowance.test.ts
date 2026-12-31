import test from "node:test";
import assert from "node:assert/strict";
import {allowanceUpdateSchema} from "../lib/ai/allowance-config.ts";
const settings={revision:1,daily_attempts:200,daily_output_tokens:1000000,reason:"Increase allowance"};
test("allowance accepts requested limits and validates both integer ranges",()=>{
 assert.equal(allowanceUpdateSchema.safeParse(settings).success,true);
 for(const values of [{daily_attempts:0},{daily_attempts:10001},{daily_attempts:2.5},{daily_output_tokens:32767},{daily_output_tokens:100000001},{daily_output_tokens:NaN},{revision:0},{reason:" "},{admin:true}])assert.equal(allowanceUpdateSchema.safeParse({...settings,...values}).success,false);
});
