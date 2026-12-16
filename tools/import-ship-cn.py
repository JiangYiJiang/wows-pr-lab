"""Export only the current ship catalog's zh names from a local WoWS global.mo."""
import json
import struct
import sys
from pathlib import Path

data = Path(__file__).resolve().parents[1] / 'app' / 'data'
raw = Path(sys.argv[1]).read_bytes()
magic, _, count, keys, values = struct.unpack_from('<5I', raw)
if magic != 0x950412de:
    raise ValueError('Unknown language pack format')


def read(table, index):
    size, offset = struct.unpack_from('<II', raw, table + 8 * index)
    return raw[offset:offset + size].decode('utf-8').strip()


ids = {s['idStr'] for name in ('shipmeta', 'ship-search')
       for s in json.loads((data / (name + '.json')).read_text(encoding='utf-8')).values()}
names = {}
for i in range(count):
    key = read(keys, i)
    if key.startswith('IDS_') and key[4:] in ids and read(values, i):
        names[key[4:]] = read(values, i)
if ids - names.keys():
    raise ValueError('Missing ship names: ' + ', '.join(sorted(ids - names.keys())))
(data / 'names_zh_cn.json').write_text(json.dumps(names, ensure_ascii=False, sort_keys=True, indent=2) + '\n', encoding='utf-8')
print(len(names), 'ships')
