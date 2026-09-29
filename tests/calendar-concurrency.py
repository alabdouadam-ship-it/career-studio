"""Run only against the disposable local PostgreSQL test database on port 55439."""
import concurrent.futures
import json
import subprocess

PSQL = [r"C:\Program Files\PostgreSQL\17\bin\psql.exe", "-h", "127.0.0.1", "-p", "55439", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At"]
USER = "33333333-3333-4333-8333-333333333333"
SLOT = "aaaaaaaa-3333-4333-8333-333333333333"
INV1 = "bbbbbbbb-3333-4333-8333-333333333333"
INV2 = "cccccccc-3333-4333-8333-333333333333"
START = "date_trunc('day',now())+interval '7 days 14 hours'"

def sql(statement):
    result = subprocess.run(PSQL, input=statement, capture_output=True, text=True, check=True)
    return result.stdout

def attempt(token, minute):
    return sql(f"""begin; set local role anon;
      select public.calendar_guest('{token}','book',jsonb_build_object(
      'id',gen_random_uuid(),'slot_id','{SLOT}',
      'starts_at',{START}+interval '{minute} minutes',
      'ends_at',{START}+interval '{minute+30} minutes',
      'person','Synthetic recruiter','company','Synthetic company'));
      select pg_sleep(1); commit;""")

sql(f"""insert into auth.users(id) values('{USER}');
insert into public.calendar_entries(id,user_id,category,title,starts_at,ends_at,mode,duration)
values('{SLOT}','{USER}','availability','Synthetic test',{START},{START}+interval '2 hours','range',30);
insert into public.calendar_invitations(id,user_id,token,label,total_limit,active_limit)
values('{INV1}','{USER}','{'a'*64}','Synthetic A',3,1),('{INV2}','{USER}','{'b'*64}','Synthetic B',3,1);""")
try:
    for tokens, minutes, expected in [(('a'*64,'b'*64),(0,0),'CONFLICT'),(('a'*64,'a'*64),(0,30),'QUOTA')]:
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            futures=[pool.submit(attempt,token,minute) for token,minute in zip(tokens,minutes)]
            results=[json.loads(next(line for line in f.result().splitlines() if line.startswith('{'))) for f in futures]
        assert sum(r.get('ok') is True for r in results)==1, results
        assert any(r.get('error')==expected for r in results),results
        sql(f"delete from public.calendar_bookings where user_id='{USER}';")
    print('Concurrent booking and quota tests passed.')
finally:
    sql(f"delete from auth.users where id='{USER}';")
