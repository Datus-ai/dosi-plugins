"""Sum up a directory of results: phases passed, cost and how the sessions worked.

    python summarize.py <out> [<earlier out> ...] [--json]
"""
import json
import sys
from pathlib import Path

PHASES = ["build", "test", "run", "review"]


def load(out):
    return [json.loads(p.read_text()) for p in sorted(Path(out).glob("*/*/result.json"))]


def of(results, phase):
    return [r["phases"][phase] for r in results if phase in r["phases"]]


def spent(phase):
    return (phase.get("cost") or 0) + (phase.get("cost_extract") or 0) + ((phase.get("operator") or {}).get("cost") or 0)


def mean(values):
    values = [v for v in values if v is not None]
    return sum(values) / len(values) if values else 0


def table(results):
    lines = ["| scenario | " + " | ".join(PHASES) + " | $ per repeat | minutes |", "|---|" + "---|" * (len(PHASES) + 2)]
    for name in sorted({r["scenario"] for r in results}):
        mine = [r for r in results if r["scenario"] == name]
        cells = [f"{sum(p['passed'] for p in of(mine, phase))}/{len(of(mine, phase))}" for phase in PHASES]
        cost = mean([sum(spent(p) for p in r["phases"].values()) for r in mine])
        minutes = mean([sum(p.get("seconds") or 0 for p in r["phases"].values()) / 60 for r in mine])
        lines.append(f"| {name} | " + " | ".join(cells) + f" | {cost:.2f} | {minutes:.1f} |")
    return "\n".join(lines)


def process(results):
    lines = ["| phase | $ | seconds | turns | tool calls | tool errors | denied | SQL past the model |", "|---|---|---|---|---|---|---|---|"]
    for phase in PHASES:
        ps = of(results, phase)
        if ps:
            lines.append(f"| {phase} | {mean([p.get('cost') for p in ps]):.2f} | {mean([p['seconds'] for p in ps]):.0f} | {mean([p['turns'] for p in ps]):.1f} "
                         f"| {mean([sum(p['tools'].values()) for p in ps]):.1f} | {mean([len(p['tool_errors']) for p in ps]):.1f} "
                         f"| {sum(len(p['denied']) for p in ps)} | {sum(p['sql_past_the_model'] for p in ps)} |")
    return "\n".join(lines)


def failures(results):
    return "\n".join(f"- {r['scenario']}/{r['repeat']} {phase} · {name}: {g['detail']}"
                     for r in results for phase, p in r["phases"].items() for name, g in p["grades"].items() if not g["ok"])


def main():
    for out in [a for a in sys.argv[1:] if not a.startswith("--")]:
        results = load(out)
        total = sum(spent(p) for r in results for p in r["phases"].values())
        print(f"## {out}\n\n{table(results)}\n\n{process(results)}\n\n{failures(results)}\n\n${total:.2f} in all\n")


if __name__ == "__main__":
    main()
