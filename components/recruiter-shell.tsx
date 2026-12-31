"use client";
import {WorkspaceSupport} from "./workspace-support";
import {DIRECTORY_DISCOVERY_ENABLED} from "@/lib/discovery";
import {useRouter} from "next/navigation";
import type {VoiceSettings} from "@/lib/voice/settings";
import {useEffect,useState,type ReactNode} from 'react';
import {LayoutDashboard,BriefcaseBusiness,Users,CalendarDays,Building2,Settings,Menu,X,LinkIcon,MessagesSquare} from 'lucide-react';
import {usePreferences,LanguageControls} from './preferences';
import {useConfirmAction} from './confirm-action';
import {RecruiterSettings} from "./recruiter-settings";
import {RecruiterShares} from './recruiter-job-tools';
import {RecruiterCandidates} from "./recruiter-candidates";
import {RecruiterWorkspace} from './recruiter-workspace';
import {PointsBadge,PointsWallet} from './points-wallet';
import {SupportNotifications} from './support-notifications';
import {AccountActivity} from './account-activity';
import {CareerCalendar} from './career-calendar';
import {CalendarAudience,CalendarOrganizer} from './calendar-audience';
import {useCalendarSeen,useCalendarFeed} from './use-calendar-feed';
import {clearRecovery} from '@/lib/recovery';
import {clearVoiceRecovery,suspendVoiceRecovery} from '@/lib/voice/recovery';
import {signOut} from '@/app/auth/actions';
import {emptyRecruiterProfile,recruiterProfileSchema,type RecruiterProfile} from '@/lib/recruiter-profile';
import {RecruiterOverview} from "./recruiter-overview";
import {ExchangeNotifications} from "./exchange-notifications";
import {RecruitmentExchanges} from "./recruitment-exchanges";
import {MemberDirectory,DirectoryWelcome} from "./member-directory";
const sections=[['overview','Vue d’ensemble','Overview',LayoutDashboard],['offers','Mes offres','My jobs',BriefcaseBusiness],['publication','Publier mes offres','Publish my jobs',BriefcaseBusiness],['candidates','Candidats','Candidates',Users],['exchanges','Mes échanges','My exchanges',MessagesSquare],['calendar','Calendrier','Calendar',CalendarDays],['sharing','Mes liens partagés','My shared links',LinkIcon],['directory','Rechercher des profils','Search profiles',Users],['identity','Mon profil et mon entreprise','My profile and company',Building2],['support','Assistance','Support',MessagesSquare],['settings','Paramètres et aide','Settings and help',Settings]] as const;
export function RecruiterShell({initialView="overview",ownerId,voice,accountEmail="",isAdmin=false,directoryContent}:{directoryContent?:ReactNode;initialView?:string;ownerId:string;voice:VoiceSettings;accountEmail?:string;isAdmin?:boolean}){
 const router=useRouter();const {locale}=usePreferences();const fr=locale==='fr';const text=(a:string,b:string)=>fr?a:b;const {confirm,confirmation}=useConfirmAction();
 const [view,setView]=useState(!DIRECTORY_DISCOVERY_ENABLED&&initialView==="directory"?"publication":initialView),[mobile,setMobile]=useState(false),[profile,setProfile]=useState<RecruiterProfile>(emptyRecruiterProfile),[revision,setRevision]=useState(0),[saved,setSaved]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
 const feed=useCalendarFeed(view==='calendar'||view==='overview');const {seen,markSeen:setSeen}=useCalendarSeen(ownerId);
 useEffect(()=>{
 const c=new AbortController();fetch('/api/recruiter/profile',{signal:c.signal,cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{setProfile(d.data);setSaved(JSON.stringify(d.data));setRevision(d.revision);setReady(true);}).catch(()=>{if(!c.signal.aborted)setNotice('Impossible de charger le profil entreprise / Company profile unavailable.');});
 return()=>c.abort();},[]);
 useEffect(()=>{function warn(e:BeforeUnloadEvent){if(ready&&JSON.stringify(profile)!==saved)e.preventDefault();}window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[profile,saved,ready]);
 function navigate(next:string){if(directoryContent){router.push('/recruiter?view='+encodeURIComponent(next));return;}if(!window.dispatchEvent(new Event("workspace-before-navigate",{cancelable:true})))return;if(document.querySelector('[role="dialog"]')){setNotice(text("Fermez la fenêtre en cours avant de changer de rubrique.","Close the current dialog before switching sections."));return;}setView(next);setMobile(false);const url=new URL(window.location.href);if(next!=='support')for(const key of ['request','purpose','exchange'])url.searchParams.delete(key);for(const key of ['id','job','cv','dossier'])url.searchParams.delete(key);url.searchParams.set('view',next);window.history.replaceState(null,'',url);}
 async function save(){if(busy)return;const parsed=recruiterProfileSchema.safeParse(profile);if(!parsed.success){setNotice(text('Vérifiez l’e-mail, le site web et les longueurs.','Check email, website and field lengths.'));return;}setBusy(true);try{const r=await fetch('/api/recruiter/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({data:parsed.data,revision})});if(!r.ok)throw Error();const d=await r.json();setRevision(d.revision);setSaved(JSON.stringify(profile));setNotice(text('Profil enregistré.','Profile saved.'));}catch{setNotice(text('Enregistrement non confirmé. Votre saisie est conservée. Rechargez la page pour récupérer la version enregistrée.','Save not confirmed. Your input is kept. Reload to retrieve the saved version.'));}finally{setBusy(false);}}
 const title=view==='points'?text("Mes points","My points"):sections.find(s=>s[0]===view)?.[fr?1:2];
 return <div className="career-app recruiter-shell"><AccountActivity/><aside className={'app-sidebar'+(mobile?' mobile-open':'')}><div className="brand-lockup"><div className="brand-mark">c</div><div><strong>Career Studio</strong><span>{text('ESPACE RECRUTEUR','RECRUITER WORKSPACE')}</span></div><button className="icon-button mobile-close" onClick={()=>setMobile(false)} aria-label={text('Fermer le menu','Close menu')}><X size={20}/></button></div><nav className="primary-nav" aria-label={text('Navigation principale','Main navigation')}>{sections.filter(([id])=>DIRECTORY_DISCOVERY_ENABLED||id!=="directory").map(([id,frLabel,enLabel,Icon])=><button key={id} className={'nav-item'+(view===id?' active':'')} aria-current={view===id?'page':undefined} onClick={()=>navigate(id)}><Icon size={18}/><span>{fr?frLabel:enLabel}</span></button>)}</nav><div className="sidebar-bottom"><strong>{profile.name||text('Mon compte','My account')}</strong><p>{profile.company}</p><button type="button" className="nav-item" onClick={async()=>{if(!await confirm({title:text("Se déconnecter ?","Sign out?"),description:text("Les brouillons locaux non enregistrés seront supprimés.","Unsaved local drafts will be removed."),action:text("Se déconnecter","Sign out")}))return;suspendVoiceRecovery(ownerId);clearRecovery(localStorage,ownerId);await clearVoiceRecovery(ownerId);await signOut();}}>{text('Déconnexion','Sign out')}</button></div></aside>{confirmation}{mobile&&<button className="recruiter-menu-overlay" onClick={()=>setMobile(false)} aria-label={text('Fermer le menu','Close menu')}/>}
 <section className="recruiter-shell-content"><header className="topbar"><button className="icon-button recruiter-mobile-toggle" onClick={()=>setMobile(true)} aria-label={text('Ouvrir le menu','Open menu')}><Menu size={22}/></button><h1>{title}</h1><div className="topbar-actions"><LanguageControls compact/><PointsBadge active={view==='points'} onOpen={()=>navigate('points')}/><SupportNotifications/><ExchangeNotifications/></div></header><main className="recruiter-section"><p role="status">{notice}</p>
 {view==='overview'&&<DirectoryWelcome recruiter onOpen={()=>navigate('directory')} onPublish={()=>navigate('publication')}/>}
 {view==='directory'&&(directoryContent??<MemberDirectory key="recruiter-browse" mode="browse" kind="recruiter"/>)}
 {view==='overview'&&<RecruiterOverview feed={feed} company={profile.company} onIdentity={()=>navigate('identity')}/>}
 <div hidden={view!=='offers'}><RecruiterWorkspace ownerId={ownerId} voice={voice} company={profile.company} location={profile.location}/></div>
 {view==='publication'&&<MemberDirectory key="recruiter-publish" mode="publish" kind="recruiter"/>}
 {view==='support'&&<WorkspaceSupport/>}
 {view==='points'&&<PointsWallet workspaceHref="/recruiter"/>}
 {view==='exchanges'&&<RecruitmentExchanges kind="recruiter" voice={voice}/>}
 {view==='candidates'&&<RecruiterCandidates/>}
 {view==='calendar'&&<CalendarAudience.Provider value={true}><CalendarOrganizer.Provider value={{company:profile.company,email:profile.email}}> <CareerCalendar feed={feed} ownerName={profile.name} seenAt={seen} onSeen={setSeen} applications={[]} trackers={{}} onOpenApplication={()=>{}} onOpenTracker={()=>{}} onTrackerSaved={()=>{}}/></CalendarOrganizer.Provider></CalendarAudience.Provider>}
 {view==='sharing'&&<RecruiterShares/>}
 {view==='identity'&&<form className="panel" onSubmit={e=>{e.preventDefault();void save();}}><h2>{text('Mon profil et mon entreprise','My profile and company')}</h2><p>{text('Ces informations préremplissent vos offres. Seules les informations publiées ou placées dans une invitation seront partagées.','These details prefill your jobs. Only information published or included in an invitation is shared.')}</p><fieldset disabled={!ready||busy}>{(['name','role','email','phone','company','website','location','description'] as const).map((key,i)=><label key={key}>{(fr?['Votre nom','Votre fonction','E-mail','Téléphone','Entreprise','Site web','Localisation','Présentation de l’entreprise']:['Your name','Your role','Email','Phone','Company','Website','Location','Company description'])[i]}{key==='description'?<textarea rows={5} maxLength={4000} value={profile[key]} onChange={e=>setProfile({...profile,[key]:e.target.value})}/>:<input type={key==='email'?'email':key==='website'?'url':'text'} value={profile[key]} onChange={e=>setProfile({...profile,[key]:e.target.value})}/>}</label>)}<button className="button button-primary">{text(busy?'Enregistrement…':'Enregistrer',busy?'Saving…':'Save')}</button></fieldset></form>}
 {view==='settings'&&<RecruiterSettings profile={profile} accountEmail={accountEmail} isAdmin={isAdmin} onIdentity={()=>navigate('identity')}/>}
 </main></section></div>;
}
