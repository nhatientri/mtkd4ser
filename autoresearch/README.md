# Autoresearch

Kaggle GPU experiment loop and offline analysis artifacts for MTKD4SER.

## Layout

- `program.md` — standing experiment protocol.
- `notes.md` — hypothesis-first experiment journal (`A0xx`, `B0xx`, `C0xx`, `D0xx`).
- `recipe_A.args`, `recipe_B.args`, `recipe_B_ftbase.args` — current locked teacher, student, and FT baseline recipes.
- `rigor.py` — hierarchical bootstrap keep/discard check (tested by `tests/test_rigor.py`).
- `kd_diag.py` — offline teacher soft-label and student–teacher agreement diagnostics.
- `kaggle/` — Kaggle kernel runner (`ark.py`, `crossfold.py`, `settings.json`; tested by `tests/test_ark.py`).
- `studies/` — standalone experiment build/report scripts (run from repo root as `python -m autoresearch.studies.<name>`).
- `reports/` — saved plain-text study reports, `experiment_rankings.txt`, and `recognition_hypotheses.txt`.
- `runs/`, `results.tsv`, `quota.tsv` — gitignored local Kaggle outputs and logs.
