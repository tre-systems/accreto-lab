# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rebound==4.6.0"]
# ///
"""Check actual release WASM against an independent adaptive integration."""

import json
import math
import subprocess

import rebound


def compare(record):
    state = record["state"]
    sim = rebound.Simulation()
    sim.G = math.tau**2
    for m, x, y, z, vx, vy, vz in state["rows"]:
        sim.add(m=m, x=x, y=y, z=z, vx=vx, vy=vy, vz=vz)
    sim.integrator = "ias15"
    sim.dt = record["settings"]["h"]
    sim.ri_ias15.epsilon = 1e-11
    e0 = sim.energy()
    errors = [0.0, 0.0]
    for samples in zip(*record["samples"], strict=True):
        t = samples[0]["t"]
        if t:
            sim.integrate(t)
        assert abs(sim.energy() / e0 - 1) < 1e-11
        for k, sample in enumerate(samples):
            assert sample["t"] == t
            host, *rows = sample["rows"]
            for row, p in zip(rows, sim.particles[1:], strict=True):
                xyz = [row[j] - host[j] for j in (1, 2, 3)]
                errors[k] = max(errors[k], math.dist(xyz, (p - sim.particles[0]).xyz))
    coarse, fine = errors
    print(
        f"{state['name']}, {t} yr, maximum sampled position error in AU"
        f"  h {coarse:.6g}  h/2 {fine:.6g}  ratio {coarse / fine:.3f}"
    )
    assert t == record["settings"]["years"]
    assert fine < 8e-6 and 14 < coarse / fine < 18


runs = json.loads(subprocess.check_output(["node", "tests/runs.mjs"]))
assert len(runs) == 2
for run in runs:
    compare(run)
