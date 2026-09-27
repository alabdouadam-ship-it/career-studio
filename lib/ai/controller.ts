import "server-only";
import { resolveConfig, runAI, type AIRequest } from "./engine";

export async function generateAI(request: AIRequest, context: { userId: string }) {
  if (!context.userId) throw new Error("Authentication required");
  // Future routing can select configuration using request.task and a trusted
  // server-loaded user profile here. For now every task uses the same model.
  return runAI(request, resolveConfig(process.env));
}
