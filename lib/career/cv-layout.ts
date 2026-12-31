import {z} from "zod";
export const cvLayoutSchema=z.object({mode:z.enum(["standard","ats"]).optional(),font:z.enum(["arial","georgia","verdana","times"]),size:z.number().int().min(9).max(13),heading:z.number().int().min(22).max(32),lineHeight:z.number().min(1.2).max(1.8),spacing:z.enum(["compact","normal","airy"]),margin:z.enum(["narrow","normal","wide"]),background:z.enum(["white","ivory","slate"]),alignment:z.enum(["left","justify"])}).strict();
export type CvLayout=z.infer<typeof cvLayoutSchema>;
export const DEFAULT_CV_LAYOUT:CvLayout={font:"arial",size:10,heading:25,lineHeight:1.5,spacing:"normal",margin:"normal",background:"white",alignment:"left"};
export const ATS_CV_LAYOUT:CvLayout={...DEFAULT_CV_LAYOUT,mode:"ats",size:11,heading:24,spacing:"compact"};
/** Enforce the simple presentation even when older theme/sidebar settings remain saved. */
export function effectiveCvLayout(layout?:CvLayout):CvLayout|undefined {
 return layout?.mode === "ats" ? {...layout,font:"arial",background:"white",alignment:"left"} : layout;
}
