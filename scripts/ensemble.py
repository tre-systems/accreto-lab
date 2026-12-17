"""Run or resume the matched full-disk study on this computer."""

import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def sources():
    # Refuse to stitch orbital segments from different native solvers.
    paths = [
        Path("Cargo.lock"),
        Path("Cargo.toml"),
        Path("examples/scenario.rs"),
        *sorted(Path("src").rglob("*.rs")),
    ]
    return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument(
        "--jobs", type=int, default=1, help="Number of independent single-thread jobs"
    )
    parser.add_argument(
        "--until", type=int, default=100000, help="Pause at a 100-year boundary"
    )
    args = parser.parse_args()
    if args.until % 100 or not 100 <= args.until <= 100000 or args.jobs < 1:
        parser.error("Use positive jobs and a multiple of 100 through 100000")
    root = args.root
    root.mkdir(parents=True, exist_ok=True)
    runs = [
        dict(seed=seed, days=days)
        for days, count in [(2, 3), (4, 5), (8, 10)]
        for seed in range(2005, 2005 + count)
    ]
    # Prioritize the seeds with partners at every resolution.
    runs.sort(key=lambda r: (r["seed"] > 2007, r["days"]))
    manifest = dict(
        runs=runs,
        years=100000,
        profiles=1000,
        sources=sources(),
        rustc=subprocess.check_output(["rustc", "-vV"], text=True),
    )
    path = root / "study.json"
    if path.exists():
        if json.loads(path.read_text()) != manifest:
            raise ValueError(
                "Study configuration or native sources differ. Use the recorded solver to resume."
            )
    else:
        path.write_text(json.dumps(manifest, indent=2) + "\n")
    subprocess.run(
        ["cargo", "build", "--release", "--locked", "--example", "scenario"], check=True
    )

    def simulate(run):
        seed, days = run["seed"], run["days"]
        name = f"{seed}-{days}"
        directory = root / name
        checkpoint = directory / "disk.json"
        if (
            checkpoint.exists()
            and json.loads(checkpoint.read_bytes())["years"] >= args.until
        ):
            return
        with (root / f"{name}.log").open("a") as f:
            print(f"Starting {name}", flush=True)
            subprocess.run(
                [
                    "target/release/examples/scenario",
                    str(directory),
                    str(args.until),
                    str(seed),
                    str(days),
                    "--profiles",
                ],
                stdout=f,
                stderr=subprocess.STDOUT,
                env={**os.environ, "RAYON_NUM_THREADS": "1"},
                check=True,
            )
        print(f"Complete {name} through {args.until}", flush=True)

    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
        jobs = {pool.submit(simulate, run): run for run in runs}
        for job in concurrent.futures.as_completed(jobs):
            if job.exception():
                failed.append(jobs[job])
                print(jobs[job], job.exception(), file=sys.stderr, flush=True)
    if failed:
        sys.exit(f"Unfinished runs: {failed}")


if __name__ == "__main__":
    main()
