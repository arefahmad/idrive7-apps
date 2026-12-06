#!/usr/bin/env python3
"""Lay Car Hub out as the car installs it (javascript/: app.js, kit/, one folder per app), without BMW's SDK, for
tools/hub_test.js. Usage: python3 tools/hub_stage.py [out dir]"""
import importlib.util, json, os, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec_ = importlib.util.spec_from_file_location('build', os.path.join(ROOT, 'kit', 'tools', 'build.py'))
b = importlib.util.module_from_spec(spec_)
spec_.loader.exec_module(b)
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/hubstage'
js = os.path.join(out, 'javascript')
shutil.rmtree(out, ignore_errors=True)
os.makedirs(os.path.join(js, 'kit'))
spec = b.hub_spec(json.load(open(os.path.join(ROOT, 'apps', 'aref_hub', 'app.json'), encoding='utf-8')))
for name, path in sorted(b.app_files('aref_hub', os.path.join(ROOT, 'apps', 'aref_hub'), []).items()):
    shutil.copy(path, os.path.join(js, name))
for mid in spec['hub']:
    mdir = os.path.join(ROOT, 'apps', mid); ms = json.load(open(os.path.join(mdir, 'app.json'), encoding='utf-8'))
    os.makedirs(os.path.join(js, mid))
    for name, path in sorted(b.app_files(mid, mdir, ms.get('share', [])).items()):
        o = os.path.join(js, mid, 'main.js' if name == 'app.js' else name)
        if os.path.isdir(path): b.pack_data.pack(path, o)
        else: shutil.copy(path, o)
    json.dump({k: ms.get(k) for k in ('id', 'title', 'version', 'settings', 'retiredSettings', 'config')}, open(os.path.join(js, mid, 'app-spec.json'), 'w'), indent=1)
kr = os.path.join(ROOT, 'kit', 'runtime')
for f in os.listdir(kr):
    p = os.path.join(kr, f)
    (shutil.copytree if os.path.isdir(p) else shutil.copy)(p, os.path.join(js, 'kit', f))
json.dump({k: spec.get(k) for k in ('id', 'title', 'version', 'screens', 'settings', 'retiredSettings', 'config', 'startWidget')}, open(os.path.join(js, 'kit', 'app-spec.json'), 'w'), indent=1)
print('staged', out, len(spec['settings']), 'settings')
