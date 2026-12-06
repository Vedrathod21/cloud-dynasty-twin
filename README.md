# Cloud Dynasty — Enterprise Operational Digital Twin (MVP)

Simulates supplier, inventory, production, workforce and finance dynamics of a manufacturer before a change is made.
All data is SYNTHETIC (`twin/seed_data.py`); `twin/erpnext_connector.py` shows how real ERPNext data would be calibrated.

```
pip install -r requirements.txt
pytest -q                         # 19 tests
python run_all.py                 # 7 scenarios x 40 runs, stats, LP, ML, recommendations -> outputs/results.json
python make_figures.py && python build_dashboard.py   # charts + static dashboard
TWIN_DEV=1 python -m twin.api     # API + dashboard on :8080 (dev keys: dev-viewer / dev-analyst / dev-admin)
```
Production: set `TWIN_API_KEYS` (never use TWIN_DEV), run `docker compose -f deploy/docker-compose.yml up`.
Modules: model · seed_data · db · scenario · sim · stats · graph · bottleneck · optimize · recommend · erpnext_connector · api.
