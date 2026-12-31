"use client";
import {Mail,Link2,LockKeyhole} from "lucide-react";
import {usePreferences} from "./preferences";
import {useEffect,useRef} from "react";
export function PrivateSignupNotice({refused=false}:{refused?:boolean}){
 const {locale}=usePreferences();const fr=locale==="fr";
 const notice=useRef<HTMLElement>(null);
 useEffect(()=>{if(refused){notice.current?.focus({preventScroll:true});notice.current?.scrollIntoView({block:"start"});}},[refused]);
 return <section ref={notice} tabIndex={-1} role={refused?"alert":undefined} id="invitation" className="panel private-signup-notice" aria-labelledby="private-signup-title">
 <LockKeyhole size={28} aria-hidden="true"/><div><h2 id="private-signup-title">{fr?"Career Studio est actuellement privé":"Career Studio is currently private"}</h2>
 {refused&&<p><strong>{fr?"Votre connexion n’a pas abouti : l’accès au site est réservé aux comptes existants et aux personnes invitées.":"Sign-in could not be completed: access is reserved for existing accounts and invited people."}</strong></p>}
 <p>{fr?"Les inscriptions ne sont pas encore ouvertes au public. Pour demander une invitation et utiliser le site, contactez Adam AL ABDOU par e-mail ou sur LinkedIn.":"Public registration is not open yet. To request an invitation and use the site, contact Adam AL ABDOU by email or on LinkedIn."}</p>
 <p>{fr?"Nous préparons une expérience qui vous aidera à mettre votre parcours en valeur et à avancer dans votre recherche d’emploi. Merci de votre intérêt, et à bientôt sur Career Studio !":"We are preparing an experience to help you showcase your background and move your job search forward. Thank you for your interest — see you soon on Career Studio!"}</p>
 <div className="landing-cta"><a className="button button-primary" href="mailto:adam.alabdou85@gmail.com"><Mail size={18}/>{fr?"Demander une invitation par e-mail":"Request an invitation by email"}</a><a className="button button-outline" href="https://www.linkedin.com/in/adam-al-abdou-746074221/" target="_blank" rel="noopener noreferrer"><Link2 size={18}/>LinkedIn</a></div>
 <small>adam.alabdou85@gmail.com</small><p><a href="#connexion">{fr?"Déjà un compte ou une invitation ? Se connecter":"Already have an account or invitation? Sign in"}</a></p></div></section>;
}
