import { AsyncLocalStorage } from "node:async_hooks";

// Never accept funding classification from browser headers. SQL reads allocations.
export const budgetContext = new AsyncLocalStorage<{userId:string;operationId?:string}>();
