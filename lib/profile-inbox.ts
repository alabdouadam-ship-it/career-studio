export type ProfileMessage={id:string;name:string;company:string;email:string;message:string;kind:"message"|"booking";created_at:string;read_at:string|null};
export type ProfileInbox={items:ProfileMessage[];total:number;unread:number};
export function inboxPage(page:number,total:number){return Math.min(page,Math.max(0,Math.ceil(total/20)-1));}
export function markInboxRead(data:ProfileInbox,id:string,unreadCount:number,filtered:boolean):ProfileInbox {
 const newlyRead=data.items.some(m=>m.id===id&&!m.read_at);
 return {...data,unread:unreadCount,total:filtered&&newlyRead?Math.max(0,data.total-1):data.total,items:data.items.map(m=>m.id===id?{...m,read_at:m.read_at??new Date().toISOString()}:m)};
}
// A refresh must not remove a message while its recipient is reading it.
export function keepOpenedMessage(next:ProfileInbox,previous:ProfileInbox|null,opened:string|null):ProfileInbox {
 const retained=previous?.items.find(m=>m.id===opened);
 return retained&&!next.items.some(m=>m.id===opened)?{...next,items:[retained,...next.items]}:next;
}
