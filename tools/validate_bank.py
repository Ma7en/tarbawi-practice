#!/usr/bin/env python3
"""التحقق من بنك الأسئلة قبل النشر. الاستخدام: python3 tools/validate_bank.py"""
import json, re, sys, collections, pathlib
from urllib.parse import urlsplit
from jsonschema import Draft202012Validator, FormatChecker

ROOT = pathlib.Path(__file__).resolve().parent.parent
ID_RE = re.compile(r"^std(01|02|03|04|05|07|08|09|10)-[0-9]{4}$")
REQ = ["id","standard","substandard","type","difficulty","question","choices","answer","explanation","source","status","version"]
errors, warnings = [], []

manifest = json.load(open(ROOT/"bank/manifest.json", encoding="utf-8"))
sub_map = {str(s["id"]): {ss["id"] for ss in s["substandards"]} for s in manifest["standards"]}
file_map = {str(s["id"]): s["file"] for s in manifest["standards"]}
schema = json.loads((ROOT/'schema/question.schema.json').read_text(encoding='utf-8'))
validator = Draft202012Validator(schema, format_checker=FormatChecker())
release = '--release' in sys.argv
preview = set(manifest.get('preview_sample_ids', []))
if release and manifest.get('private_local_practice') is True: errors.append('أزل إعداد التدريب المحلي قبل النشر')
if release and preview: errors.append('احذف استثناءات المعاينة قبل النشر')
all_ids = set()
items_by_id = {}
stems = set()
visible_total = 0
total = 0

for sid, fname in file_map.items():
    path = ROOT/"bank"/fname
    if not path.exists():
        errors.append(f"{fname}: الملف غير موجود"); continue
    try:
        data = json.load(open(path, encoding="utf-8"))
    except Exception as e:
        errors.append(f"{fname}: JSON غير صالح: {e}"); continue
    schema_errors = list(validator.iter_errors(data))
    if schema_errors:
        for e in schema_errors: errors.append(f'{fname}: {e.json_path}: {e.message}')
        continue
    if str(data.get("standard")) != sid:
        errors.append(f"{fname}: حقل standard={data.get('standard')} لا يطابق المعيار {sid}")
    pos = collections.Counter()
    for q in data.get("questions", []):
        qid = q.get("id", "???")
        for f in REQ:
            if f not in q: errors.append(f"{qid}: حقل ناقص {f}")
        if not ID_RE.match(str(q.get("id",""))): errors.append(f"{qid}: صيغة id غير صحيحة")
        elif not q["id"].startswith(f"std{int(sid):02d}-"): errors.append(f"{qid}: id لا يطابق ملف المعيار {sid}")
        if q["id"] in all_ids: errors.append(f"{qid}: id مكرر")
        all_ids.add(q.get("id"))
        items_by_id[q["id"]] = q
        stem = ' '.join(q['question'].split())
        if stem in stems: errors.append(f'{qid}: نص سؤال مكرر')
        stems.add(stem)
        kind = q['source']['kind']
        if kind == 'link_only': errors.append(f'{qid}: الروابط الخارجية تحفظ خارج ملفات الأسئلة')
        if kind == 'licensed' and (not q['source'].get('license') or not q['source'].get('ref','').startswith('https://')):
            errors.append(f'{qid}: يلزم رابط مصدر ورخصة موثقة')
        if release and q['status'] != 'approved': errors.append(f'{qid}: أزل الأسئلة غير المعتمدة من ملفات النشر')
        if q['status'] == 'approved' or (qid in preview and kind == 'original' and q['status'] == 'draft'): visible_total += 1
        if str(q.get("standard")) != sid: errors.append(f"{qid}: standard لا يطابق الملف")
        if q.get("substandard") not in sub_map.get(sid, set()):
            errors.append(f"{qid}: substandard '{q.get('substandard')}' ليس من معايير المعيار {sid} الفرعية")
        if q.get("type") != "mcq": errors.append(f"{qid}: type غير مدعوم")
        if q.get("difficulty") not in (1,2,3): errors.append(f"{qid}: difficulty خارج 1-3")
        ch = q.get("choices", [])
        if len(ch) != 4: errors.append(f"{qid}: عدد الخيارات {len(ch)} != 4")
        if len(set(ch)) != len(ch): errors.append(f"{qid}: خيارات مكررة")
        a = q.get("answer")
        if not isinstance(a, int) or not (0 <= a < len(ch)): errors.append(f"{qid}: answer خارج النطاق")
        else: pos[a] += 1
        if len(str(q.get("question",""))) < 10: errors.append(f"{qid}: نص السؤال قصير جدًا")
        if len(str(q.get("explanation",""))) < 10: errors.append(f"{qid}: الشرح قصير جدًا")
        if q.get("source",{}).get("kind") not in ("original","licensed","link_only"): errors.append(f"{qid}: source.kind غير صالح")
        if q.get("status") not in ("draft","reviewed","approved"): errors.append(f"{qid}: status غير صالح")
    approved = sum(1 for q in data.get("questions",[]) if q.get("status")=="approved")
    total += approved
    target = next(s["target_count"] for s in manifest["standards"] if str(s["id"])==sid)
    if approved < target: (errors if release else warnings).append(f"{fname}: {approved}/{target} سؤال معتمد")
    if pos:
        spread = max(pos.values()) - min(pos.get(i,0) for i in range(4))
        if spread > len(data["questions"])//2 and len(data["questions"]) >= 8:
            warnings.append(f"{fname}: توزيع مواضع الإجابة الصحيحة غير متوازن {dict(pos)}")

if manifest.get('item_source_file'):
    ledger_name = manifest['item_source_file']
    if ledger_name != 'item-sources.json':
        errors.append('اسم ملف مراجع الأسئلة يجب أن يكون item-sources.json')
    else:
        try:
            ledger = json.loads((ROOT/'bank'/ledger_name).read_text(encoding='utf-8'))
            ledger_schema = json.loads((ROOT/'schema/item-sources.schema.json').read_text(encoding='utf-8'))
            Draft202012Validator(ledger_schema, format_checker=FormatChecker()).validate(ledger)
            seen = set()
            for c in ledger['citations']:
                q = items_by_id.get(c['id'])
                url = urlsplit(c['url'])
                identity = (c['id'], c['version'], c['url'], c['locator'])
                if not q or q['version'] != c['version'] or q['source']['kind'] != 'original':
                    errors.append(f"{c['id']}: المرجع لا يطابق النسخة المحددة من سؤال أصلي")
                elif release and q['status'] != 'approved':
                    errors.append(f"{c['id']}: المرجع يرتبط بسؤال غير معتمد")
                if identity in seen: errors.append(f"{c['id']}: مرجع مكرر")
                else: seen.add(identity)
                if url.scheme != 'https' or not url.hostname or url.username or url.password:
                    errors.append(f"{c['id']}: رابط مرجع غير صالح")
        except Exception as e:
            errors.append(f'{ledger_name}: {e}')
if not preview <= all_ids: errors.append('تتضمن قائمة المعاينة معرفات غير موجودة')
print(f"الأسئلة الظاهرة في النسخة: {visible_total} | الأسئلة المعتمدة تحريريًا: {total}")
for w in warnings: print("تحذير:", w)
if errors:
    for e in errors: print("خطأ:", e)
    sys.exit(1)
print("الفحص ناجح: لا أخطاء.")
