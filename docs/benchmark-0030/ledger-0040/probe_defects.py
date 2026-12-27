"""Second-round follow-up: probe five defects the reviewers reported, in every delivered project. Free.

usage: probe_defects.py <results-dir>   (the RESULTS of pair.sh). Not part of the acceptance rules.
"""
import json, os, subprocess, sys, tempfile
from pathlib import Path
R = Path(sys.argv[1]).resolve()
def run(src,d,*a):
    p=subprocess.run([sys.executable,"-B","-m","tinyledger.cli","--ledger","l.json",*a],cwd=d,env={**os.environ,"PYTHONPATH":str(src)},capture_output=True,text=True)
    return p.returncode,p.stderr
for arm in("before","after"):
  for n in range(1,6):
    src=R/f"par-{n}-{arm}/proj/src"; o={}
    def fresh():
        d=Path(tempfile.mkdtemp()); r=run(src,d,"add","2026-03-01","Coffee","-1.00"); assert r[0]==0,r; return d
    d=fresh();b=(d/"l.json").read_bytes();(d/"r.json").write_text('[{"category":"\\ud800","contains":"coffee"}]')
    rc,e=run(src,d,"categorise","r.json");o["surrogate_keeps_ledger"]=(d/"l.json").read_bytes()==b and rc==2
    d=fresh();(d/"s.csv").write_text("date,description,amount\n2026-03-05,"+"x"*140000+",-1.00\n")
    rc,e=run(src,d,"import","s.csv");o["huge_field_no_traceback"]="Traceback" not in e
    d=fresh();(d/"s.csv").write_text("date,description,amount\n2026-03-05,TV,-1,234.50\n")
    run(src,d,"import","s.csv");o["split_amount_not_misread"]=len(json.loads((d/"l.json").read_text()))==1
    d=fresh();(d/"r.json").write_text("["*200000);rc,e=run(src,d,"categorise","r.json");o["nested_rules_no_traceback"]="Traceback" not in e
    d=fresh();os.chmod(d/"l.json",0o400);rc,e=run(src,d,"add","2026-03-02","z","-1");o["readonly_respected"]=rc!=0
    s=(src/"tinyledger/store.py").read_text();o["atomic"]="replace(" in s
    log=subprocess.run(["git","log","--format=%s","--reverse","main..HEAD"],cwd=src,capture_output=True,text=True).stdout
    o["half_fixed_in"]=[l for l in log.splitlines() if "half" in l.lower() or "round" in l.lower()]
    o["trailer"]=subprocess.run(["git","log","--format=%b","main..HEAD"],cwd=src,capture_output=True,text=True).stdout.count("Co-Authored")
    print(arm,n,{k:(int(v) if isinstance(v,bool) else v) for k,v in o.items()})
