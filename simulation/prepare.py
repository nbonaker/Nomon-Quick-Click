"""Rebuild the five timing profiles and development split using only the standard library."""
import argparse
import csv
import io
import json
from pathlib import Path
import random
import re
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
USERS = json.loads((HERE / "profiles.json").read_text())
OUTPUT = ROOT / "test-results/layout-optimization/inputs.json"


def development_set(path):
    # Match the original shuffle, including the first-seen order of the strata.
    strata = {}
    with path.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source, delimiter="\t", quoting=csv.QUOTE_NONE):
            level = int(row["difficulty"])
            text = row["phrase"]
            if not re.fullmatch("[a-z']+( [a-z']+)*", text):
                raise ValueError(f"Unsupported characters in {row['phraseID']}")
            strata.setdefault(level, []).append(dict(
                phrase_id=row["phraseID"], reference=text, difficulty=level))
    if sorted(strata) != list(range(1, 11)) or any(len(g) != 100 for g in strata.values()):
        raise ValueError("Expected 100 recommended Reddit phrases per difficulty level")
    rng = random.Random(20261218)
    for group in strata.values():
        rng.shuffle(group)
    ordered = []
    for i in range(100):
        order = list(range(1, 11))
        rng.shuffle(order)
        ordered.extend(strata[level][i] for level in order)
    dev, test = ordered[:300], ordered[300:]
    if len({r["phrase_id"] for r in ordered}) != 1000:
        raise ValueError("Duplicate phrase ID")
    if {r["reference"] for r in dev} & {r["reference"] for r in test}:
        raise ValueError("A phrase appears in both development and test")
    return dev


def offsets_and_exclusions(rows):
    # Keep indices stable. Rejection sampling replaces only excluded draws.
    groups = []
    for row in rows:
        if int(row["Click Num"]) == 1:
            groups.append([])
        groups[-1].append(row)
    offsets, exclude = [], []
    for i, group in enumerate(groups):
        row = group[0]
        session = row["Session Num"]
        offsets.append(round(1000 * float(row["Click Time Relative (s)"]), 2))
        reset = (i > 0 and groups[i-1][0]["Session Num"] == session
                 and row["Selection Num"] == "1")
        after_periods = i >= 2 and all(
            g[0]["Session Num"] == session and g[0]["Selection"] == "."
            for g in groups[i-2:i])
        zeroes = len(group) > 1 and all(float(r["Click Time Relative (s)"]) == 0 for r in group)
        if reset or after_periods or zeroes:
            exclude.append(i)
    return offsets, exclude


def repeat_observations(rows, excluded):
    """Keep each follow-up offset paired with its own readiness interval in ms."""
    observations = []
    group = -1
    for i, row in enumerate(rows):
        number = int(row["Click Num"])
        if number == 1:
            group += 1
            continue
        if group in excluded:
            continue
        prev = rows[i-1]
        if (int(prev["Click Num"]) + 1 != number or any(
                prev[k] != row[k] for k in ("Session Num", "Phrase Num", "Selection Num", "Clock Period (s)"))):
            continue
        offset = float(row["Click Time Relative (s)"])
        dead = float(row["Dead Time (s)"])
        period = float(row["Clock Period (s)"])
        noon = dead - offset
        if 0 < dead <= 15 and noon > 0 and period > 0:
            observations.append([round(x * 1000, 2) for x in (offset, max(0, noon-period), noon)])
    if not observations:
        raise ValueError("No eligible follow-up presses")
    return observations


def study_sum(values):
    # Reproduce the original mixed integer/float sum across Python versions.
    # Clamp endpoints below are integers. The study added the first fractional
    # value normally, then used compensated addition for the rest.
    total = 0
    correction = 0.0
    for value in values:
        updated = total + value
        if isinstance(total, float):
            # Neumaier summation for nonnegative terms.
            if total >= value:
                correction += (total - updated) + value
            else:
                correction += (value - updated) + total
        total = updated
    return total + correction


def readiness(intervals):
    # Equal-weight mixture of uniforms over the acquisition intervals.
    points = sorted({t for interval in intervals for t in interval})
    cdf = [study_sum(max(0, min(1, (x-lo)/(hi-lo))) for lo, hi in intervals) / len(intervals)
           for x in points]
    return dict(n=len(intervals), time=[x*1000 for x in points], cdf=cdf)


def preparation(rows):
    # This separate estimate uses transitions between consecutive selections,
    # from the last press on the old clock to the first press on a new one.
    samples = {"letter": [], "prediction": []}
    for prev, row in zip(rows, rows[1:]):
        if int(row["Click Num"]) != 1 or int(row["Selection Num"]) <= 1:
            continue
        if any(prev[k] != row[k] for k in ("Session Num", "Phrase Num", "Phrase Text")):
            continue
        if int(prev["Selection Num"]) + 1 != int(row["Selection Num"]):
            continue
        selection = row["Selection"]
        period = float(row["Clock Period (s)"])
        if selection == prev["Selection"] or period != float(prev["Clock Period (s)"]):
            continue
        if selection.endswith("_"):
            kind = "prediction"
        elif (len(selection) == 1 and selection.isalpha()) or selection == "'":
            kind = "letter"
        else:
            continue
        dead = float(row["Dead Time (s)"])
        noon = dead - float(row["Click Time Relative (s)"])
        if 0 < dead <= 15 and noon > 0:
            samples[kind].append((max(0, noon-period), noon))
    return {kind: readiness(intervals) for kind, intervals in samples.items()}


def build(phrases, osf):
    dev = development_set(phrases)
    offsets, excluded, ranges, repeats = {}, {}, {}, {}
    with zipfile.ZipFile(osf) as outer:
        task = io.BytesIO(outer.read("User Data/text_entry_task.zip"))
    with zipfile.ZipFile(task) as archive:
        for user in USERS:
            content = archive.read(f"text_entry_task/participant_{user}_text_click_data.csv")
            rows = list(csv.DictReader(io.StringIO(content.decode("utf-8-sig"))))
            if not rows or any(r["Task"] != "text" or r["Target"] for r in rows):
                raise ValueError(f"Unexpected text-entry data for profile {user}")
            offsets[user], excluded[user] = offsets_and_exclusions(rows)
            ranges[user] = preparation(rows)
            repeats[user] = repeat_observations(rows, set(excluded[user]))
            print(f"{user}  {len(offsets[user])} first presses, {len(excluded[user])} excluded, "
                  f"{len(repeats[user])} follow-up presses")
    return dict(dev=dev, offsets=offsets, excluded=excluded, ranges=ranges, repeats=repeats)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--phrases", type=Path,
                        default=ROOT / "reddit-difficulty-rated-recommended-set.txt")
    parser.add_argument("--osf", type=Path, default=ROOT / "9nx48-osfstorage-archive.zip")
    args = parser.parse_args()
    for path in (args.phrases, args.osf):
        if not path.is_file():
            parser.error(f"Missing {path}. See simulation/README.md for inputs.")
    data = build(args.phrases, args.osf)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=OUTPUT.parent, delete=False) as f:
        json.dump(data, f, allow_nan=False)
        f.write("\n")
    Path(f.name).replace(OUTPUT)
    print(f"Saved {len(data['dev'])} development phrases and {len(USERS)} profiles to {OUTPUT}")


if __name__ == "__main__":
    main()
