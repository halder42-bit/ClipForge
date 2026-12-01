"""Diagnóstico local; --test hace una solicitud pequeña por modelo configurado."""
import argparse
import asyncio
import json
import httpx
from pipeline import validate_provider, safe_detail, _record_global_usage
from ai_selection import candidates, options, number, request, checked


async def check(test=False):
    rows=candidates();failed=False
    print('Orden configurado: '+' → '.join(r['provider'] for r in rows))
    if not rows:
        print('No hay proveedores configurados con clave.');return 1
    segments=[{'start':0,'end':3,'text':'Hola, bienvenidos al stream.'}]
    payload=json.dumps({'criterio':'saludos','transcripcion':segments})
    async with httpx.AsyncClient() as client:
        for row in rows:
            provider,model=row['provider'],row['model']
            try:
                validate_provider(provider,model)
                if test:
                    limit=number(provider.upper()+'_SELECTION_TIMEOUT',options()['timeout'],1,60)
                    raw=await request(client,row,payload,limit,_record_global_usage)
                    checked(raw,segments)
                print(provider+': '+('API verificada' if test else 'configurado (clave aún no verificada)')+' · '+model)
            except Exception as exc:failed=True;print(provider+': '+safe_detail(exc))
    return 1 if failed else 0


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--test',action='store_true',help='Consume una solicitud pequeña por modelo, con el límite de selección (10 s por defecto).')
    return asyncio.run(check(parser.parse_args().test))


if __name__=='__main__':raise SystemExit(main())
