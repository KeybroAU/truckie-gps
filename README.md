# Truckie GPS map data

Built by `scripts/update_networks.py` on the main branch and refreshed every 4 hours by
the "Update map data" workflow, which commits here only when a source changed. The app
downloads `manifest.json` and any network file whose SHA-256 differs from its copy.

| File | Source | Licence |
| --- | --- | --- |
| `networks/wa.json` | Main Roads Western Australia, Tandem Drive 1-10 All Networks | CC BY 4.0 |
| `networks/tas.json` | Tasmanian Department of State Growth, B-double 23 m and 26 m networks | CC BY 4.0 |
| `networks/act.json` | ACT Government, B-double routes | ACT Government |

State outlines from the Australian Bureau of Statistics ASGS 2021, CC BY 4.0.
