import {redirect} from 'next/navigation';
import {pointsSession} from '@/lib/points/server';
import {AdminOperations} from '@/components/admin-operations';
export const dynamic='force-dynamic';
export default async function OperationsPage(){const s=await pointsSession().catch(()=>null);if(!s)redirect('/login');if(!s.admin)redirect('/');return <AdminOperations/>;}
