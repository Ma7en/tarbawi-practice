#!/usr/bin/env python3
import json, sys
from pathlib import Path
root = Path(__file__).resolve().parent.parent
output = Path(sys.argv[1]) if len(sys.argv) > 1 else root.parent / 'tarbawi-preview.html'
html = (root / 'index.html').read_text(encoding='utf-8')
manifest = json.loads((root / 'bank/manifest.json').read_text(encoding='utf-8'))
paths = ['bank/manifest.json', *[f"bank/{s['file']}" for s in manifest['standards']]]
if manifest.get("item_source_file"):
    paths.append("bank/" + manifest["item_source_file"])
data = {path: json.loads((root / path).read_text(encoding='utf-8')) for path in paths}
html = html.replace('<link rel="stylesheet" href="assets/styles.css">', '<style>\n' + (root / 'assets/styles.css').read_text() + '\n</style>')
html = html.replace('<script defer src="assets/app.js"></script>', '<script type="application/json" id="offline-bank">' + json.dumps(data, ensure_ascii=False).replace('<', '\\u003c') + '</script>\n<script>\n' + (root / 'assets/app.js').read_text() + '\n</script>')
output.write_text(html, encoding='utf-8')
print(output)
