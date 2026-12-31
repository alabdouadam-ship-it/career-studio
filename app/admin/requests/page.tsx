import {redirect} from 'next/navigation';
import {pointsSession} from '@/lib/points/server';
import {RequestCenter} from '@/components/request-center';
export default async function RequestsPage(){const s=await pointsSession().catch(()=>null);if(!s)redirect('/login');if(!s.admin)redirect('/');return <RequestCenter admin/>;}
