#!/usr/bin/env python3
"""Motorway exit numbers of the US for ETA Bar's directions pill (apps/aref_eta/eta/exits.js), from OpenStreetMap ((c) OpenStreetMap contributors, ODbL).

  python3 tools/make_exits.py FOLDER     FOLDER: one Overpass answer per state (the junctions with their ramps: see QUERY)
Writes apps/aref_eta/data/exits/<lat>_<lon>.json, one per degree: [[lat, lon, "76A", ["WI 190 East", "Capitol Drive"]], ...] (lat, lon in 1e-5 degrees from the tile's corner)."""
import glob, json, math, os, re, sys
QUERY = "[out:json];area['ISO3166-2'='US-WI'][admin_level=4]->.a;node(area.a)[highway=motorway_junction]->.j;way(bn.j)[highway~'_link$']->.w;.j out body qt;.w out body qt;"
NUM = re.compile(r'^\d{1,4}[A-Z]?(?:[-/][A-Z])?$')

def number(s):
    """OSM's number as shown: '76A', '76A-B', '310C'; None for a list or a name."""
    s = re.sub(r'\s+', '', str(s or '')).upper().replace('–', '-').replace(';', '-')
    s = re.sub(r'^(\d+)([A-Z])[-/,&]\1([A-Z])$', r'\1\2-\3', s)
    s = re.sub(r'^(\d+)([A-Z])(?:[-/,&][A-Z])*[-/,&]([A-Z])$', r'\1\2-\3', s)
    return s if NUM.match(s) else None

def main(folder):
    nodes, ways = {}, {}
    for f in sorted(glob.glob(os.path.join(folder, '*.json'))):
        for e in json.load(open(f))['elements']:
            (nodes if e['type'] == 'node' else ways)[e['id']] = e
    out, seen = {}, set()
    def add(n, ref, to):
        ref = number(ref)
        key = (n['id'], ref, tuple(to))
        if not ref or key in seen: return
        seen.add(key)
        la, lo = math.floor(n['lat']), math.floor(n['lon'])
        out.setdefault('%d_%d' % (la, lo), []).append([round((n['lat'] - la) * 1e5), round((n['lon'] - lo) * 1e5), ref, to])
    left = set()
    for w in ways.values():
        t, n = w.get('tags', {}), nodes.get(w['nodes'][0])
        if not n or t.get('oneway') == '-1': continue                     # (only ramps that leave the road there)
        to = []
        for k in ('destination:ref', 'destination:street', 'destination', 'destination:ref:to'):
            to += [x.strip() for x in t.get(k, '').split(';') if x.strip() and x.strip().lower() != 'none']
        to = list(dict.fromkeys(to))[:6]
        ref = t.get('junction:ref') or n.get('tags', {}).get('ref')
        if ref: add(n, ref, to); left.add(n['id'])
    for n in nodes.values():
        if n['id'] not in left and n.get('tags', {}).get('ref'): add(n, n['tags']['ref'], [x.strip() for x in n['tags'].get('exit_to', '').split(';') if x.strip()][:6])
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'aref_eta', 'data', 'exits')
    os.makedirs(d, exist_ok=True)
    for f in glob.glob(os.path.join(d, '*.json')): os.remove(f)
    for k, v in out.items():
        json.dump(sorted(v, key=lambda r: (r[0], r[1], r[2])), open(os.path.join(d, k + '.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(nodes), 'junctions,', sum(map(len, out.values())), 'exits with a number in', len(out), 'tiles')
main(sys.argv[1])
