import importlib.util, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location("calib", Path(__file__).resolve().parents[2] / "scripts" / "calibrate_discovery.py")
calib = importlib.util.module_from_spec(spec); spec.loader.exec_module(calib)
T = {"ast_detect": 0.4, "ast_uncertain": 0.15, "ast_with_clap": 0.1, "z_detect": 2.0, "z_uncertain": 1.5, "clap_rank_max": 5}


def test_status_rules():
    assert calib.status({"ast_max": 0.5, "z": 0, "rank": 30}, T) == "detected"
    assert calib.status({"ast_max": 0.12, "z": 2.5, "rank": 2}, T) == "detected"
    assert calib.status({"ast_max": 0.04, "z": 2.9, "rank": 1}, T) == "uncertain"      # CLAP alone is not enough
    assert calib.status({"ast_max": 0.01, "z": 0.2, "rank": 9}, T) == "rejected"


def test_metrics_and_labels_absent_unless_listed():
    clips = [{"audio": "a", "present": ["tabla"]}, {"audio": "b", "present": []}]
    raw = {"a": [{"label": "tabla", "ast_max": 0.6, "z": 0, "rank": 1}, {"label": "sitar", "ast_max": 0.6, "z": 0, "rank": 2}],
           "b": [{"label": "tabla", "ast_max": 0.0, "z": 0, "rank": 9}, {"label": "sitar", "ast_max": 0.0, "z": 0, "rank": 9}]}
    per = calib.evaluate(clips, raw, T)
    assert per["tabla"] == {"tp": 1, "fp": 0, "fn": 0, "tn": 1} and per["sitar"]["fp"] == 1
    assert calib.f1(per["tabla"])[2] == 1.0 and calib.f1(per["sitar"])[2] == 0.0
