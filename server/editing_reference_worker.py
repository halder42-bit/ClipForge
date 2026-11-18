"""Isolated visual interpretation; parent enforces a hard subprocess deadline."""
import json, sys
from pathlib import Path
from editing import ask_recipe
import pipeline

if __name__ == '__main__':
    folder=Path(sys.argv[1])
    data=json.loads((folder/'vision-input.json').read_text())
    def report(**kwargs):
        print('CF_REFERENCE_PROGRESS '+json.dumps({'message':str(kwargs.get('message','Analizando fotogramas…'))[:180]},ensure_ascii=False),flush=True)
    try:
        result=ask_recipe(data['text'],report,data['images'])
    except Exception as exc:
        result={'error':pipeline.safe_detail(exc),'provider':'local'}
    (folder/'vision-result.json').write_text(json.dumps(result,ensure_ascii=False))
