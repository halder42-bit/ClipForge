"""Isolated visual interpretation; parent enforces a hard subprocess deadline."""
import json, sys
from pathlib import Path
from editing import ask_recipe

if __name__ == '__main__':
    folder=Path(sys.argv[1])
    data=json.loads((folder/'vision-input.json').read_text())
    result=ask_recipe(data['text'],lambda **kw:None,data['images'])
    (folder/'vision-result.json').write_text(json.dumps(result,ensure_ascii=False))
