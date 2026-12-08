"""Short AI attempts with continuous recovery, diagnostics and reusable cache."""
import asyncio
import hashlib
import json
import math
import os
import re
import secrets
import time
from email.utils import parsedate_to_datetime
from pathlib import Path

import httpx
import pipeline as p

SCHEMA = 1
MAX_EVENTS = 400
TEMPORARY = {'quota', 'timeout', 'connection', 'transient'}


def number(name, default, low, high):
    try:
        value = float(os.environ.get(name, default))
        if not math.isfinite(value) or not low <= value <= high:
            raise ValueError()
        return value
    except (ValueError, TypeError):
        raise p.ProcessingError(f'{name}: usa un valor entre {low} y {high}.') from None


def options(value=None):
    value = {} if value is None else value
    if not isinstance(value, dict) or set(value) - {'strategy', 'order', 'timeout', 'workers'}:
        raise ValueError('Opciones de análisis de IA inválidas.')
    result = {
        'strategy': value.get('strategy', os.environ.get('AI_SELECTION_STRATEGY', 'fast')),
        'order': value.get('order', os.environ.get('AI_SELECTION_ORDER', 'adaptive')),
        'timeout': value.get('timeout', number('AI_SELECTION_TIMEOUT', 10, 1, 60)),
        'workers': value.get('workers', number('AI_SELECTION_WORKERS', 2, 1, 2)),
    }
    if result['strategy'] not in ('fast', 'economy') or result['order'] not in ('adaptive', 'configured'):
        raise ValueError('Elige modo rápido/ahorro y orden adaptativo/configurado.')
    for key, low, high in [('timeout', 1, 60), ('workers', 1, 2)]:
        v = result[key]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not low <= v <= high:
            raise ValueError('Límite de análisis inválido: '+key)
    if result['workers'] != int(result['workers']):
        raise ValueError('Usa uno o dos bloques simultáneos.')
    result['workers'] = int(result['workers'])
    return result


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.'+secrets.token_hex(5)+'.tmp')
    try:
        tmp.write_text(json.dumps(data, ensure_ascii=False), encoding='utf8')
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def root():
    return Path(os.environ.get('DATA_DIR', '/data'))


def candidates():
    rows = []
    for provider in p.provider_chain():
        model = os.environ.get(provider.upper()+'_SELECTION_MODEL', p.provider_model(provider)).strip()
        rows.append({'provider': provider, 'model': model, 'strong': False})
    strong_provider = os.environ.get('AI_SELECTION_STRONG_PROVIDER', '').strip().lower()
    strong_model = os.environ.get('AI_SELECTION_STRONG_MODEL', '').strip()
    if strong_provider or strong_model:
        if not strong_model or not p.provider_ready(strong_provider) or strong_provider not in p.provider_chain():
            raise p.ProcessingError('El modelo de escalado necesita un proveedor configurado en tu cadena y un identificador de modelo.')
        if not any(r['provider']==strong_provider and r['model']==strong_model for r in rows):
            rows.append({'provider': strong_provider, 'model': strong_model, 'strong': True})
    return rows


def identity(row):
    provider = row['provider']
    key = 'CLOUDFLARE_API_TOKEN' if provider == 'cloudflare' else provider.upper()+'_API_KEY'
    # Fingerprints remain server-side. A changed credential/model gets fresh health.
    raw = json.dumps([provider, row['model'], os.environ.get(key,''), os.environ.get('CLOUDFLARE_ACCOUNT_ID','')])
    return hashlib.sha256(raw.encode()).hexdigest()


def health_snapshot():
    data = p._read_json(root()/'ai-provider-health.json', {})
    out = []
    for row in candidates():
        stats = data.get(identity(row), {})
        samples = stats.get('samples', [])[-20:]
        out.append({**row, 'samples': len(samples),
            'success_rate': round(sum(x['ok'] for x in samples)/len(samples),3) if samples else None,
            'seconds': round(sum(x['seconds'] for x in samples)/len(samples),2) if samples else None,
            'timeout': number(row['provider'].upper()+'_SELECTION_TIMEOUT',options()['timeout'],1,60),
            'blocked': bool(stats.get('blocked')), 'retry_at': stats.get('retry_at',0),
            'last_error': stats.get('last_error','')})
    return {'options': options(), 'providers': out, 'max_requests': 2,
            'hedge_seconds': number('AI_SELECTION_HEDGE_SECONDS',3,.1,30),
            'block_budget': number('AI_SELECTION_BLOCK_BUDGET',40,1,180),
            'auto_retry': True}


def prepare_retry():
    """Explicit retry permits a fresh config check, never bypassing rate limits.

    Called under the job lock while no analysis is active. Checkpoints stay intact.
    """
    path=root()/'ai-provider-health.json'
    health=p._read_json(path,{})
    changed=False
    for row in candidates():
        state=health.get(identity(row),{})
        if state.get('blocked'):
            state.update(blocked=False,consecutive=0)
            changed=True
    if changed:write(path,health)


class Failure(Exception):
    def __init__(self, kind, message, status=None, retry_after=None):
        super().__init__(message)
        self.kind, self.status, self.retry_after = kind, status, retry_after


class TemporaryUnavailable(p.QuotaError):
    """The block is pending, not failed. Only recoverable candidates are retried."""
    def __init__(self, message, providers):
        super().__init__(message)
        self.providers = providers


class SelectionPaused(p.ProcessingError):
    pass


def retry_after(headers):
    value = headers.get('retry-after')
    try:
        delay = float(value)
    except (ValueError, TypeError):
        try:
            delay = parsedate_to_datetime(value).timestamp()-time.time()
        except (ValueError, TypeError, OverflowError):
            return None
    return max(1, min(86400, delay)) if math.isfinite(delay) else None


def checked(raw, group):
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
        if not isinstance(data, dict) or not isinstance(data.get('clips'), list) or len(data['clips']) > 200:
            raise ValueError()
        hits = []
        for hit in data['clips']:
            if not isinstance(hit, dict) or isinstance(hit.get('start'), bool) or isinstance(hit.get('end'), bool):
                raise ValueError()
            a, b = float(hit['start']), float(hit['end'])
            if not math.isfinite(a+b) or not group[0]['start']-.05 <= a < b <= group[-1]['end']+.05:
                raise ValueError()
            a, b = max(a,group[0]['start']), min(b,group[-1]['end'])
            if not any(s['end'] > a and s['start'] < b for s in group):
                raise ValueError()
            hits.append({'start':a,'end':b,'title':str(hit.get('title','Momento'))[:200],
                         'reason':str(hit.get('reason',''))[:1000]})
        return hits
    except (KeyError, ValueError, TypeError, OverflowError):
        raise Failure('invalid', 'Respuesta inválida: JSON, clips o tiempos fuera del bloque.') from None


async def request(client, row, payload, timeout, on_usage):
    """One HTTP attempt. Cancellation closes the response; no SDK retry sleeps."""
    provider, model = row['provider'], row['model']
    try:
        p.validate_provider(provider, model)
    except p.ProcessingError as exc:
        raise Failure('config', str(exc)) from None
    if provider == 'gemini':
        if not re.fullmatch(r'[a-zA-Z0-9._-]+', model):
            raise Failure('config', 'Identificador de modelo Gemini inválido.')
        url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
        headers = {'x-goog-api-key':os.environ.get('GEMINI_API_KEY','')}
        body = {'systemInstruction':{'parts':[{'text':p.INSTRUCTIONS}]},
                'contents':[{'role':'user','parts':[{'text':payload}]}],
                'generationConfig':{'responseMimeType':'application/json'}}
    else:
        urls = {'groq':'https://api.groq.com/openai/v1', 'openrouter':'https://openrouter.ai/api/v1',
                'openai':'https://api.openai.com/v1',
                'cloudflare':'https://api.cloudflare.com/client/v4/accounts/'+os.environ.get('CLOUDFLARE_ACCOUNT_ID','')+'/ai/v1'}
        url = urls[provider]+'/chat/completions'
        key = 'CLOUDFLARE_API_TOKEN' if provider=='cloudflare' else provider.upper()+'_API_KEY'
        headers = {'Authorization':'Bearer '+os.environ.get(key,'')}
        body = {'model':model, 'messages':[{'role':'system','content':p.INSTRUCTIONS},{'role':'user','content':payload}],
                'response_format':{'type':'json_object'}, 'max_completion_tokens' if provider=='groq' else 'max_tokens':2048}
        if provider=='groq' and model.startswith('openai/gpt-oss-'):body['reasoning_effort']='low'
        if provider=='openai':body['store']=False
        if provider=='openrouter':body['provider']={'require_parameters':True,'max_price':{'prompt':0,'completion':0}}
    try:
        async with asyncio.timeout(timeout):
            async with client.stream('POST',url,headers=headers,json=body,timeout=timeout) as response:
                code, retry = response.status_code, retry_after(response.headers)
                raw = bytearray()
                async for chunk in response.aiter_bytes():
                    raw.extend(chunk)
                    if len(raw)>1024*1024:raise Failure('invalid','La respuesta supera el límite de 1 MB.',code)
                try:data=json.loads(raw)
                except (ValueError, UnicodeError):data={}
                if code>=400:
                    kind=('quota' if code==429 else 'size' if code==413 else
                          'transient' if code>=500 or code in (408,409) else
                          'request' if code in (400,422) else 'config')
                    detail=data.get('error',{}).get('message','') if isinstance(data,dict) and isinstance(data.get('error'),dict) else ''
                    raise Failure(kind, f'{provider} HTTP {code}. '+p.safe_detail(Exception(detail))[:400],code,retry)
                if not isinstance(data,dict):raise Failure('invalid','El proveedor devolvió un JSON inesperado.',code)
                event=p._usage_event(model,data.get('usageMetadata' if provider=='gemini' else 'usage',{}),response.headers,gemini=provider=='gemini')
                on_usage(provider,event)
                if provider=='gemini':
                    choices=data.get('candidates',[])
                    if not choices or choices[0].get('finishReason')!='STOP':raise Failure('invalid','Gemini devolvió una respuesta incompleta o bloqueada.')
                    return ''.join(x.get('text','') for x in choices[0].get('content',{}).get('parts',[]) if not x.get('thought'))
                choices=data.get('choices',[])
                if not choices or choices[0].get('finish_reason')!='stop':raise Failure('invalid',provider+' devolvió una respuesta incompleta.')
                return choices[0].get('message',{}).get('content')
    except (TimeoutError, httpx.TimeoutException):
        raise Failure('timeout', f'{provider}: agotó el límite de {timeout:g} segundos.') from None
    except (AttributeError, KeyError, TypeError, IndexError):
        raise Failure('invalid', provider+': estructura de respuesta inesperada.') from None
    except httpx.HTTPError as exc:
        raise Failure('connection', provider+': error de conexión ('+type(exc).__name__+').') from None


class Selection:
    def __init__(self, folder, progress, usage_update, settings=None):
        self.folder=Path(folder) if folder else None
        self.progress,self.usage_update=progress,usage_update
        self.options=options(settings)
        self.providers=candidates()
        self.health=p._read_json(root()/'ai-provider-health.json',{}) if self.folder else {}
        self.busy=set();self.inflight=0;self.completed=0;self.total=0
        self.hedge=number('AI_SELECTION_HEDGE_SECONDS',3,.1,30)
        self.budget=number('AI_SELECTION_BLOCK_BUDGET',40,1,180)
        self.cooldown=number('AI_SELECTION_COOLDOWN',60,1,3600)
        self.waiting={}
        self.rejected={}
        previous=p._read_json(self.folder/'ai-diagnostics.json',{}) if self.folder else {}
        self.events=previous.get('events',[])[-MAX_EVENTS:];self.started=time.time()
        self.run_id=secrets.token_hex(8)
        for event in self.events:
            if event.get('status') in ('running','waiting'):event.update(status='interrupted',reason='Intento o espera anterior interrumpido al reiniciar el motor.')
        self.cache=root()/'analysis-cache'/'selection'
        self.ttl=number('AI_SELECTION_CACHE_DAYS',7,0,90)*86400

    def persist(self):
        if self.folder:
            write(self.folder/'ai-diagnostics.json',{'version':SCHEMA,'options':self.options,
                'started':self.started,'run':self.run_id,'completed':self.completed,'total':self.total,
                'waiting':list(self.waiting.values()),'events':self.events[-MAX_EVENTS:]})

    def event(self, row, block, status, **extra):
        item={'id':secrets.token_hex(8),'run':self.run_id,'block':block,'provider':row.get('provider',''),
              'model':row.get('model',''),'status':status,'started':time.time(),**extra}
        self.events.append(item);self.events=self.events[-MAX_EVENTS:];self.persist();return item

    def usage(self, provider, event):
        p._record_global_usage(provider,event)
        if self.folder:
            snapshot=p._record_job_usage(self.folder,provider,event)
            if self.usage_update:self.usage_update(snapshot)

    def state(self,row):
        return self.health.setdefault(identity(row),{'samples':[],'consecutive':0,'retry_at':0,'blocked':False})

    def available(self,row):
        s=self.state(row)
        return not s.get('blocked') and s.get('retry_at',0)<=time.time()

    def order(self):
        def score(row):
            samples=self.state(row).get('samples',[])[-20:]
            if not samples:return self.options['timeout']*.75
            good=[x['seconds'] for x in samples if x['ok']]
            latency=sum(good)/len(good) if good else self.options['timeout']
            return latency+(1-sum(x['ok'] for x in samples)/len(samples))*self.options['timeout']*2
        return sorted(self.providers,key=score) if self.options['order']=='adaptive' else self.providers

    def record(self,row,seconds,failure=None):
        state=self.state(row)
        state['samples']=(state.get('samples',[])+[{'ok':not failure,'seconds':round(seconds,3)}])[-20:]
        state['consecutive']=state.get('consecutive',0)+1 if failure else 0
        state['last_error']=p.safe_detail(failure)[:500] if failure else ''
        state['last_kind']=failure.kind if failure else ''
        if not failure:state.update(retry_at=0,blocked=False)
        elif failure.kind=='config':state['blocked']=True
        elif failure.retry_after is not None or failure.kind=='quota' or state['consecutive']>=2:
            state['retry_at']=time.time()+max(1,failure.retry_after if failure.retry_after is not None else self.backoff(row))
        self.persist_health()

    def backoff(self,row):
        # Repeated outages slow down probes, without increasing HTTP timeouts.
        return min(max(self.cooldown,300),self.cooldown*2**min(8,max(0,self.state(row).get('consecutive',0)-1)))

    def persist_health(self):
        if self.folder:
            # Bound history across old keys/models without exposing their fingerprints.
            write(root()/'ai-provider-health.json',dict(list(self.health.items())[-100:]))

    async def wait_for_providers(self,providers,block):
        """Stay pending until a candidate recovers, even beyond the old 120 s cap."""
        event=None
        start=time.monotonic();previous=None
        try:
            while True:
                rows=[r for r in providers if not self.state(r).get('blocked')]
                if not rows:raise p.QuotaError(self.unavailable_reason(None))
                if any(self.available(r) for r in rows):break
                row=min(rows,key=lambda r:self.state(r).get('retry_at',0))
                retry_at=self.state(row)['retry_at']
                remaining=max(0,math.ceil(retry_at-time.time()))
                current=(identity(row),retry_at,remaining)
                if current!=previous:
                    self.waiting[block]={**row,'block':block,'retry_at':retry_at}
                    if event is None:
                        event=self.event(row,block,'waiting',retry_at=retry_at,
                            reason='Fallo temporal. El bloque sigue pendiente y se reintentará automáticamente.')
                    else:
                        event.update(provider=row['provider'],model=row['model'],retry_at=retry_at)
                        self.persist()
                    self.progress(60+int(15*self.completed/max(1,self.total)),
                        f'IA: {self.completed}/{self.total} bloques · pausa temporal de {row["provider"]}: {remaining} s. Se reanudará automáticamente.')
                    previous=current
                await asyncio.sleep(min(1,max(.01,retry_at-time.time())))
            if event:event['status']='resumed'
        except asyncio.CancelledError:
            if event:event.update(status='interrupted',reason='Espera interrumpida; los bloques completados se conservan.')
            raise
        finally:
            if event:event['seconds']=round(time.monotonic()-start,3)
            self.waiting.pop(block,None);self.persist()

    def unavailable_reason(self,last):
        details=[]
        for row in self.providers:
            state=self.state(row)
            wait=max(0,math.ceil(state.get('retry_at',0)-time.time()))
            status=('configuración rechazada; pulsa Reintentar para comprobarla de nuevo' if state.get('blocked') else
                    f'en pausa; próximo intento en {wait} s' if wait else 'intentos agotados en este bloque')
            reason=state.get('last_error','')
            details.append(f'{row["provider"]} ({row["model"]}): {status}'+(f' — {reason}' if reason else ''))
        reason=' | '.join(details) or 'No hay proveedores configurados.'
        if last and str(last) not in reason:reason=p.safe_detail(last)+' | '+reason
        return reason+' No quedan respaldos disponibles para este bloque. Los bloques completados se conservan; no vuelvas a subir el video.'

    def paths(self,row,payload):
        old=hashlib.sha256((row['provider']+row['model']+p.INSTRUCTIONS+payload).encode()).hexdigest()
        digest=hashlib.sha256((str(SCHEMA)+old).encode()).hexdigest()
        paths=[self.folder/('selection-'+old+'.json')] if self.folder else []
        if self.folder and self.ttl:paths.append(self.cache/(digest+'.json'))
        return paths

    def cached(self,row,payload,group):
        for path in self.paths(row,payload):
            try:
                if path.parent==self.cache and time.time()-path.stat().st_mtime>self.ttl:continue
                value=checked(json.loads(path.read_text()),group)
                self.register_cache(path)
                return value
            except (OSError, ValueError, Failure):pass
        return None

    def register_cache(self,path):
        if self.folder and path.parent==self.cache:
            manifest=self.folder/'ai-cache-keys.json'
            keys=set(p._read_json(manifest,[]));keys.add(path.name);write(manifest,sorted(keys))

    def save_cache(self,row,payload,hits):
        for path in self.paths(row,payload):
            write(path,{'clips':hits});self.register_cache(path)

    async def attempt(self,client,row,payload,group,block,limit):
        event=self.event(row,block,'running',timeout=limit)
        start=time.monotonic()
        self.progress(60+int(15*self.completed/max(1,self.total)),f'IA: {self.completed}/{self.total} bloques · consultando {row["provider"]} ({row["model"]})')
        try:
            try:
                async with asyncio.timeout(limit):
                    raw=await request(client,row,payload,limit,self.usage)
            except TimeoutError:
                raise Failure('timeout',row['provider']+': agotó el límite de respuesta.') from None
            hits=checked(raw,group)
            self.record(row,time.monotonic()-start)
            self.save_cache(row,payload,hits)
            event.update(status='valid',seconds=round(time.monotonic()-start,3),matches=len(hits))
            return hits,event
        except Failure as exc:
            if exc.kind!='size':self.record(row,time.monotonic()-start,exc)
            event.update(status=exc.kind,seconds=round(time.monotonic()-start,3),reason=p.safe_detail(exc),http=exc.status)
            raise
        except asyncio.CancelledError:
            event.update(status='cancelled',seconds=round(time.monotonic()-start,3),reason='Otra respuesta válida ganó o el bloque se detuvo. La cancelación no garantiza devolución de cuota.')
            raise
        finally:
            asyncio.current_task().finished_at=time.monotonic()
            self.busy.discard(row['provider']);self.inflight-=1;self.persist()

    async def ask(self,client,group,block,depth=0,deadline=None):
        payload=json.dumps({'criterio':self.criterion,'transcripcion':[{k:s[k] for k in ('start','end','text')} for s in group]},ensure_ascii=False)
        for row in self.order():
            value=self.cached(row,payload,group)
            if value is not None:
                self.event(row,block,'cache',seconds=0,matches=len(value));return value
        rejected=self.rejected.setdefault(hashlib.sha256(payload.encode()).hexdigest(),{})
        attempts={};tasks={};deadline=deadline if deadline is not None else time.monotonic()+self.budget;first=None;skipped=set();last=None
        invalid='invalid' in rejected.values()
        try:
            while True:
                for task in sorted([t for t in tasks if t.done()],key=lambda t:getattr(t,'finished_at',0)):
                    row=tasks.pop(task)
                    try:
                        hits,event=task.result();event['status']='selected';self.persist();return hits
                    except Failure as exc:
                        last=exc;invalid=invalid or exc.kind=='invalid'
                        if exc.kind in ('invalid','request'):rejected[identity(row)]=exc.kind
                        if exc.kind=='size':
                            if len(group)<2 or depth>=8:raise p.ProcessingError('El bloque mínimo supera el límite del proveedor.') from None
                            for other in tasks:other.cancel()
                            await asyncio.gather(*tasks,return_exceptions=True);tasks.clear()
                            self.event(row,block,'split',reason='Dividiendo el bloque por el límite de tamaño.')
                            mid=len(group)//2
                            return await self.ask(client,group[:mid],block,depth+1,deadline)+await self.ask(client,group[mid:],block,depth+1,deadline)
                if time.monotonic()>=deadline:
                    self.event({},block,'budget',reason='Terminó la ronda de consultas; los bloques pendientes se reintentan automáticamente.')
                    for task,row in tasks.items():
                        if not task.done():
                            self.record(row,self.budget,Failure('timeout','Límite de la ronda de consultas alcanzado.'))
                    break
                hedge=tasks and self.options['strategy']=='fast' and first is not None and time.monotonic()-first>=self.hedge
                if (not tasks or hedge and len(tasks)<2) and self.inflight<2:
                    eligible=[]
                    for row in self.order():
                        key=identity(row)
                        state=self.state(row)
                        if key in attempts or key in rejected or row['strong'] and not invalid:continue
                        if not self.available(row):
                            if key not in skipped:
                                state=self.state(row);self.event(row,block,'skipped',reason=state.get('last_error','En enfriamiento.'),retry_at=state.get('retry_at',0));skipped.add(key)
                            continue
                        eligible.append(row)
                    row=next((r for r in eligible if r['provider'] not in self.busy),None)
                    if row:
                        key=identity(row);attempts[key]=attempts.get(key,0)+1
                        self.busy.add(row['provider']);self.inflight+=1
                        limit=min(number(row['provider'].upper()+'_SELECTION_TIMEOUT',self.options['timeout'],1,60),deadline-time.monotonic())
                        task=asyncio.create_task(self.attempt(client,row,payload,group,block,limit));tasks[task]=row
                        if first is None:first=time.monotonic()
                    elif not tasks and not eligible and self.inflight==0:
                        break
                if tasks:await asyncio.wait(tasks,timeout=.05,return_when=asyncio.FIRST_COMPLETED)
                elif self.inflight:await asyncio.sleep(.05)
                else:break
            recoverable=[r for r in self.providers if not self.state(r).get('blocked')
                         and identity(r) not in rejected and (not r['strong'] or invalid)]
            if recoverable:
                for row in recoverable:
                    # A whole round failed: do not hammer a provider whose first
                    # connection/timeout error has not opened its circuit yet.
                    state=self.state(row)
                    if identity(row) in attempts and self.available(row) and state.get('last_kind') in TEMPORARY:
                        state['retry_at']=time.time()+self.backoff(row)
                self.persist_health()
                raise TemporaryUnavailable(self.unavailable_reason(last),recoverable)
            raise p.QuotaError(self.unavailable_reason(last))
        finally:
            for task in tasks:
                if not task.done():task.cancel()
            await asyncio.gather(*tasks,return_exceptions=True)

    async def run(self,segments,criterion):
        if not self.providers:raise p.ProcessingError('Configura al menos un proveedor de IA en .env.')
        self.criterion=criterion
        seconds=number('AI_SELECTION_BLOCK_SECONDS',180,30,600)
        overlap=min(20,seconds/4)
        groups=[];start=segments[0]['start'] if segments else 0;last=segments[-1]['end'] if segments else 0
        while start<last:
            group=[s for s in segments if s['end']>start and s['start']<start+seconds]
            if group:groups.append(group)
            start+=seconds-overlap
        self.total=len(groups);self.persist()
        if self.folder and self.cache.exists():
            # A completed stream can be deleted while another one is selecting.
            files=[]
            for path in self.cache.glob('*.json'):
                try:files.append((path.stat().st_mtime,path))
                except FileNotFoundError:continue
            for i,(modified,path) in enumerate(sorted(files,reverse=True)):
                if i>=1000 or time.time()-modified>self.ttl:path.unlink(missing_ok=True)
        gate=asyncio.Semaphore(self.options['workers'])
        async with httpx.AsyncClient(follow_redirects=False,limits=httpx.Limits(max_connections=2,max_keepalive_connections=2)) as client:
            async def block(index,group):
                async with gate:
                    while True:
                        try:
                            result=await self.ask(client,group,index+1)
                            break
                        except TemporaryUnavailable as exc:
                            await self.wait_for_providers(exc.providers,index+1)
                    self.completed+=1;self.persist()
                    self.progress(60+int(15*self.completed/max(1,self.total)),f'IA: {self.completed}/{self.total} bloques completados')
                    return result
            tasks=[asyncio.create_task(block(i,g)) for i,g in enumerate(groups)]
            async def watch_pause():
                while True:
                    if self.folder and p._read_json(self.folder/'job.json',{}).get('pause_requested'):
                        raise SelectionPaused('Análisis pausado por ti. Los bloques completados se conservan.')
                    await asyncio.sleep(.2)
            watcher=asyncio.create_task(watch_pause())
            batch=asyncio.gather(*tasks)
            try:
                done,_=await asyncio.wait((batch,watcher),return_when=asyncio.FIRST_COMPLETED)
                if watcher in done:await watcher
                results=await batch
                return [hit for rows in results for hit in rows]
            finally:
                watcher.cancel()
                batch.cancel()
                for task in tasks:
                    if not task.done():task.cancel()
                await asyncio.gather(batch,watcher,*tasks,return_exceptions=True)


def select(segments,criterion,progress,folder=None,usage_update=None,settings=None):
    return asyncio.run(Selection(folder,progress,usage_update,settings).run(segments,criterion))


def clear_job_cache(folder):
    """Deleting a stream also evicts the reusable selections it created or read."""
    for name in p._read_json(Path(folder)/'ai-cache-keys.json',[]):
        if isinstance(name,str) and re.fullmatch(r'[a-f0-9]{64}\.json',name):
            (root()/'analysis-cache'/'selection'/name).unlink(missing_ok=True)
