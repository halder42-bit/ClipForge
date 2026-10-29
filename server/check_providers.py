"""Local diagnostic: configuration only by default; --test makes tiny real API calls."""
import argparse, json
from pipeline import ai_provider, provider_chain, provider_ready, provider_model, validate_provider, gemini_response, groq_response, compatible_response, safe_detail

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--test',action='store_true',help='Consume una solicitud pequeña por proveedor configurado para validar acceso.')
    args=parser.parse_args();chain=provider_chain();failed=False
    print('Orden configurado: '+' → '.join(chain))
    if not provider_ready(ai_provider()):print('Falta la clave del proveedor principal.');failed=True
    payload=json.dumps({'criterio':'saludos','transcripcion':[{'start':0,'end':3,'text':'Hola, bienvenidos al stream.'}]})
    for provider in chain:
        try:
            validate_provider(provider)
            if args.test:
                progress=lambda *a:None
                text=gemini_response(payload,progress) if provider=='gemini' else groq_response(payload,progress) if provider=='groq' else compatible_response(provider,payload,progress)
                if not isinstance(json.loads(text).get('clips'),list):raise ValueError('Respuesta sin lista de clips.')
            print(provider+': '+('API verificada' if args.test else 'configurado (clave aún no verificada)')+' · '+provider_model(provider))
        except Exception as exc:failed=True;print(provider+': '+safe_detail(exc))
    return 1 if failed else 0

if __name__=='__main__':raise SystemExit(main())
