import {z} from "zod";
export const allowanceUpdateSchema=z.object({
 revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
 daily_attempts:z.number().int().min(1).max(10000),
 daily_output_tokens:z.number().int().min(32768).max(100000000),
 reason:z.string().trim().min(3).max(300),
}).strict();
export type AllowancePolicy={revision:number;daily_attempts:number;daily_output_tokens:number};
