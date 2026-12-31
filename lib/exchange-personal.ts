import {z} from "zod";
const id=z.string().uuid();
export const personalInput=z.discriminatedUnion("action",[
 z.object({action:z.literal("seen"),id,through:z.string().datetime({offset:true})}),
 z.object({action:z.literal("archive"),id,archived:z.boolean()}),
 z.object({action:z.literal("notes"),id,revision:z.number().int().min(0),notes:z.string().max(12000),report:z.string().max(16000),preferences:z.string().max(2000)}),
 z.object({action:z.enum(["report","preferences"]),id,consent:z.literal(true),text:z.string().trim().min(1).max(16000)})
]);
export type PersonalDraft={notes:string;report:string;preferences:string;revision:number;archived:boolean};
