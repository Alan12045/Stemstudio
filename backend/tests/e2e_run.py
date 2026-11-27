"""Real end-to-end run through the HTTP API (no mocks): upload -> job -> stems -> mix -> export. Usage: python e2e_run.py MIX.wav MODE"""
import sys, time, os, json
from fastapi.testclient import TestClient
from app.main import app
mix, mode = sys.argv[1], sys.argv[2]
with TestClient(app) as c:
    r = c.post("/api/v1/projects", files={"file": open(mix, "rb")}, data={"title": "bench", "rights_confirmed": "true"}); print(r.status_code, r.json().get("source"))
    pid = r.json()["id"]
    r = c.post(f"/api/v1/projects/{pid}/jobs", json={"mode": mode}); jid = r.json()["job_id"]; t = time.time()
    while True:
        j = c.get(f"/api/v1/jobs/{jid}").json()
        if j["status"] not in ("queued", "running"): break
        time.sleep(3)
    print("job", j["status"], j["stage"], j["error"], f"{time.time()-t:.0f}s")
    v = c.get(f"/api/v1/projects/{pid}/versions/current").json()
    print("consistency", v["model_config"].get("consistency"), v["model_config"].get("notes"))
    for s in v["stems"]: print(s["label"], s["role"], s["quality"], s["warnings"])
    for cd in v["candidates"]:
        if cd["status"] != "rejected": print("cand", cd["label"], cd["status"], cd["score"], cd["extract_status"])
    e = c.post(f"/api/v1/projects/{pid}/exports", json={"bit_depth": "24"}); print("export", e.status_code, e.json())
    json.dump({"pid": pid, "version": v}, open("/tmp/e2e_out.json", "w"))
