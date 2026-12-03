#!/usr/bin/env python3
"""Fail CI unless the final Android artifact meets Google's DEX thresholds."""
from pathlib import Path
import json
import sys

MINIMUM = 0.25
REQUIRED = {
    "shrinkingRatio": "Shrinking",
    "optimizationRatio": "Optimization",
    "obfuscationRatio": "Obfuscation",
}


def fail(message: str) -> None:
    raise SystemExit(f"DEX optimization gate failed: {message}")


def main() -> None:
    if len(sys.argv) != 2:
        fail("usage: verify-r8-optimization.py <android-analyze-report.json>")
    report_path = Path(sys.argv[1])
    if not report_path.is_file():
        fail(f"Android analysis report not found: {report_path}")
    try:
        report = json.loads(report_path.read_text(encoding="utf-8"))
    except Exception as exc:
        fail(f"analysis output is not valid JSON: {exc}")

    results = report.get("results")
    if not isinstance(results, list) or not results:
        fail("android analyze returned no artifact results")

    checked = 0
    for result in results:
        bundle = (((result or {}).get("optimization") or {}).get("bundleAnalysisResult") or {})
        if not bundle:
            continue
        checked += 1
        agp = str(bundle.get("agpVersion") or "")
        r8 = bundle.get("r8Json") or {}
        stats = r8.get("stats") or {}
        marker = bundle.get("r8DexMarkerMetadata") or {}
        if not agp or not r8.get("version"):
            fail("final AAB is missing AGP/R8 metadata; refusing DEX heuristic-only certification")
        if marker.get("r8Enabled") is not True:
            fail("R8 marker metadata does not confirm R8 is enabled")
        for key, label in REQUIRED.items():
            value = stats.get(key)
            if not isinstance(value, (int, float)):
                fail(f"{label} ratio missing from the AAB's R8 metadata")
            ratio = float(value)
            print(f"{label}: {ratio * 100:.2f}%")
            if ratio < MINIMUM:
                fail(f"{label} is {ratio * 100:.2f}%, below Google's 25% minimum")
        dex_bytes = int(bundle.get("uncompressedDexSizeBytes") or 0)
        print(f"Uncompressed DEX: {dex_bytes} bytes")
        print(f"AGP: {agp}; R8: {r8.get('version')}")
    if checked == 0:
        fail("no AAB optimization analysis was present")
    print("All three DEX optimization metrics meet the 25% threshold.")


if __name__ == "__main__":
    main()
