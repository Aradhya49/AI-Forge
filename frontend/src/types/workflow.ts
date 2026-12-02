import type { SdlcMethodology } from './project';
export interface WorkflowPhase { id:string; name:string; gate:boolean; dependsOn:string[]; status:'pending'|'active'|'awaiting_approval'|'completed'; }
export interface Workflow { methodology:SdlcMethodology; cycle:number; revision:number; phases:WorkflowPhase[]; history:{action:string;phaseId:string|null;cycle:number;actor:string;at:string}[]; }
