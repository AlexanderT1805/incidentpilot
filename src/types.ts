export type SQL = string|number|null;
export interface DB {
 run(sql:string,...args:SQL[]):Promise<number>;
 all<T>(sql:string,...args:SQL[]):Promise<T[]>;
}
export type User={login:string,role:'admin'|'member'};
export type Evidence={id:string;type:'sentry'|'github';url:string;detail:string};
export type EventRecord={id:string;title:string;at:string;release?:string;url:string;log:string};
export type Report={summary:string;cause:string;confidence:'low'|'medium'|'high';evidenceIds:string[];steps:string[];evidence:Evidence[];model:string};
export type Incident={id:string;title:string;updated:string;status:'pending'|'creating'|'created'|'rejected'|'uncertain';event:string;issue:string|null;approval_at:string|null};
export type Config=Record<string,string|undefined>;
export interface Providers{
 list():Promise<EventRecord[]>;
 commits(event:EventRecord):Promise<Evidence[]>;
 analyze(evidence:Evidence[]):Promise<unknown>;
 issue(title:string,body:string):Promise<string>;
 findIssue(marker:string):Promise<string|null>;
 notify(message:string):Promise<void>;
 configured():Record<string,boolean>;
 model:string;
}
