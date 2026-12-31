import {z} from "zod";
export const budgetRateSchema=z.object({
  provider:z.string().min(1).max(100),model:z.string().min(1).max(150),kind:z.enum(["text","audio"]),
  inputUsdPerMillion:z.number().min(0).max(10000),outputUsdPerMillion:z.number().min(0).max(10000),
  audioUsdPerMinute:z.number().min(0).max(100),
}).strict();
export const budgetSettingsSchema=z.object({
  mode:z.enum(["manual","automatic"]),freeLimitUsd:z.number().positive().max(1000000),
  alertUsd:z.number().positive().max(1000000),automaticScope:z.enum(["free","all"]),
  pausedScope:z.enum(["none","free","all"]),rates:z.array(budgetRateSchema).max(100),
}).strict().superRefine((v,c)=>{
  if(v.alertUsd>v.freeLimitUsd)c.addIssue({code:"custom",message:"Alert must not exceed budget"});
  if(new Set(v.rates.map(r=>JSON.stringify([r.provider,r.model,r.kind]))).size!==v.rates.length)c.addIssue({code:"custom",message:"Duplicate rate"});
});
export type BudgetSettings=z.infer<typeof budgetSettingsSchema>;
export const defaultBudgetSettings:BudgetSettings={mode:"manual",freeLimitUsd:200,alertUsd:100,automaticScope:"free",pausedScope:"none",rates:[]};
