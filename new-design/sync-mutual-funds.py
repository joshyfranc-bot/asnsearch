#!/usr/bin/env python3
"""Cache publicly permitted Indian mutual-fund NAV data for ASNsearch."""
import json, os, sys, tempfile, urllib.request, urllib.parse, datetime

DEST = sys.argv[1] if len(sys.argv) > 1 else "/var/www/asnsearch-site/data/mutual-funds.json"
BASE = "https://mfnav.in/api"
def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ASNsearch-NAV-Sync/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=40) as response:
        return json.load(response)
def sync():
    latest = get_json(BASE + "/date/latest")["latest_nav_date"]
    datetime.date.fromisoformat(latest)
    cached = {}
    if os.path.isfile(DEST):
        with open(DEST, encoding="utf-8") as file:
            previous = json.load(file)
        if previous.get("latest_date") == latest and previous.get("funds"):
            print("NAV cache already current:", latest)
            return
        cached = {str(x["scheme_code"]): x for x in previous.get("funds", []) if x.get("scheme_code")}
    page = 1
    received = 0
    expected = None
    while True:
        query = urllib.parse.urlencode({"page": page, "page_size": 10000})
        result = get_json(BASE + "/date/" + latest + "?" + query)
        if result.get("nav_date") != latest or not isinstance(result.get("data"), list):
            raise ValueError("Unexpected NAV response")
        rows = result["data"]
        total = int(result["total"])
        if total <= 0 or (expected is not None and total != expected):
            raise ValueError("Empty or inconsistent NAV data")
        expected = total
        for row in rows:
            code = row.get("scheme_code")
            nav = row.get("nav")
            name = row.get("scheme_name")
            if not code or not name or nav is None:
                raise ValueError("Incomplete NAV record")
            cached[str(code)] = {"scheme_code":code, "scheme_name":name, "fund_house":row.get("fund_house") or "", "category":row.get("category") or "", "sub_category":row.get("sub_category") or "", "isin":row.get("isin") or "", "nav":nav, "nav_date":latest}
        received += len(rows)
        if received >= total:
            break
        if not rows or page >= 20:
            raise ValueError("Incomplete NAV pages")
        page += 1
    payload = {"latest_date":latest,"synced_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),"source":"AMFI NAV data via mfnav.in","funds":list(cached.values())}
    directory=os.path.dirname(os.path.abspath(DEST))
    os.makedirs(directory,exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix=".nav-",dir=directory)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as file:
            json.dump(payload,file,ensure_ascii=False,separators=(",",":"))
        os.chmod(tmp,0o644)
        os.replace(tmp,DEST)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    print("NAV cache updated:",latest,"records:",len(cached))
if __name__=="__main__":
    try: sync()
    except Exception as exc:
        print("NAV sync failed; previous cache preserved:",exc,file=sys.stderr)
        sys.exit(1)
