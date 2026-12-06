from twin.seed_data import build_seed_model
from twin.bottleneck import train_predictor

def test_predictor_beats_chance_and_rule_on_heldout_runs():
    clf, m = train_predictor(build_seed_model(), n_runs=30)
    assert m["auc"] > 0.9 and m["auc"] > m["rule_baseline_auc"]
