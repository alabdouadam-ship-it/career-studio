import {z} from "zod";
export const recruiterProfileSchema=z.object({
 name:z.string().trim().max(200), role:z.string().trim().max(200),
 email:z.union([z.literal(""),z.string().email().max(320)]),phone:z.string().max(60),
 company:z.string().trim().max(200),website:z.union([z.literal(""),z.string().url().max(1000).refine(v=>/^https?:\/\//i.test(v))]),
 location:z.string().max(200),description:z.string().max(4000),
}).strict();
export type RecruiterProfile=z.infer<typeof recruiterProfileSchema>;
export const emptyRecruiterProfile:RecruiterProfile={name:"",role:"",email:"",phone:"",company:"",website:"",location:"",description:""};
