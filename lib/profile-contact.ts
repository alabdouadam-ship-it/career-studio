import {z} from "zod";
export const profileContactInput=z.object({token:z.string().regex(/^[a-f0-9]{64}$/),action:z.enum(["message","booking"]),name:z.string().trim().min(1).max(200),company:z.string().trim().max(200).default(""),email:z.string().trim().email().max(320),message:z.string().trim().max(4000).default(""),consent:z.literal(true),website:z.string().max(0).default("")}).strict().superRefine((v,c)=>{if(v.action==="message"&&!v.message)c.addIssue({code:"custom",path:["message"],message:"Required"});if(v.action==="booking"&&!v.company)c.addIssue({code:"custom",path:["company"],message:"Required"});});
export const profileContactSettings=z.discriminatedUnion("action",[
 z.object({action:z.literal("save"),profile:z.string().uuid(),enabled:z.boolean(),invitation:z.string().uuid().nullable(),scope:z.enum(["none","all","group","legacy"]).optional(),group:z.string().trim().max(80).optional(),cutoff:z.number().int().min(0).max(720).optional()}).strict(),
 z.object({action:z.literal("delete"),profile:z.string().uuid(),id:z.string().uuid()}).strict()
]);
