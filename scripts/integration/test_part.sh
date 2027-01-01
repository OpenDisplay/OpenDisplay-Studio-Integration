# Both workflows use the same selection, workers, coverage and skipped-test policy.
set -euo pipefail
mkdir -p build/results
selection=$(python -m scripts.integration.suite_parts "$PART")
echo "Coverage below is for part $PART alone. The other job may reach more."
python -m pytest $selection -n 4 --dist worksteal \
  --basetemp=build/pytest --junitxml=build/results/pytest.xml \
  --cov=custom_components.opendisplay_studio --cov-report=term-missing
python -m scripts.integration.skipped_tests build/results/pytest.xml
