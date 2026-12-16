# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rebound==4.6.0"]
# ///
"""Find each passage independently from IAS15 steps and compare with release WASM."""

import json
import math
import subprocess

import rebound


def start(state):
    sim = rebound.Simulation()
    sim.G = math.tau**2
    sim.integrator = "ias15"
    sim.ri_ias15.epsilon = 1e-11
    sim.dt = 1e-5
    for m, x, y, z, vx, vy, vz in state["rows"]:
        sim.add(m=m, x=x, y=y, z=z, vx=vx, vy=vy, vz=vz)
    return sim


def pair(sim):
    p = sim.particles[-1] - sim.particles[-2]
    return (
        math.hypot(*p.xyz),
        math.hypot(*p.vxyz),
        sum(x * v for x, v in zip(p.xyz, p.vxyz)),
    )


def root(left, right, index, threshold=0):
    # The laboratory solver does not supply the bracket.
    for _ in range(60):
        mid = (left.t + right.t) / 2
        if right.t - left.t < 1e-14:
            break
        probe = left.copy()
        probe.integrate(mid)
        if pair(probe)[index] >= 0 if index == 2 else pair(probe)[0] <= threshold:
            right = probe
        else:
            left = probe
    return right


def encounter(sim, years, floor):
    closest = sim.copy()
    while sim.t < years:
        left = sim.copy()
        sim.step()
        if sim.t > years:
            sim = left.copy()
            sim.integrate(years)
        end = sim
        if pair(left)[2] < 0 <= pair(end)[2]:
            end = root(left, end, 2)
        if pair(end)[0] <= floor:
            return root(left, end, 0, floor), True
        if pair(end)[0] < pair(closest)[0]:
            closest = end.copy()
    return closest, False


def compare(case):
    state, settings = case["state"], case["settings"]
    threshold = max(settings["stopAU"], sum(state["radii"][-2:]))
    ref, hit = encounter(start(state), settings["years"], threshold)
    d, v, _ = pair(ref)
    errors = [0.0] * 5
    for result in case["results"]:
        event = result["stats"]["closest"]
        assert bool(result["stats"]["stop"]) == hit
        assert (event["i"], event["j"]) == (ref.N - 2, ref.N - 1)
        deltas = [
            abs(ref.t - event["time"]),
            abs(d - event["distance"]),
            abs(v - event["speed"]),
        ]
        for i, value in enumerate(deltas):
            errors[i] = max(errors[i], value)
        sim = start(state)
        e0 = sim.energy()
        for frame in result["samples"]:
            if frame["time"] > 0:
                sim.integrate(frame["time"])
            assert abs(sim.energy() / e0 - 1) < 1e-10
            for row, p in zip(frame["rows"], sim.particles, strict=True):
                errors[3] = max(errors[3], math.dist(row[1:4], p.xyz))
                errors[4] = max(errors[4], math.dist(row[4:], p.vxyz))
        assert abs(sim.t - (ref.t if hit else settings["years"])) < 1e-10
    print(
        state["name"],
        "stop" if hit else "pass",
        f"{d:.9g}",
        *(f"{e:.3g}" for e in errors),
    )
    limits = [1e-10, 1e-10, 1e-6, 1e-8, 1e-6]
    assert all(e < limit for e, limit in zip(errors, limits)), errors
    return hit


print("case | min AU | max errors t, separation, relative speed, position, velocity")
cases = json.loads(subprocess.check_output(["node", "tests/encounters.mjs"]))
hits = [compare(c) for c in cases]
assert hits == [False, True, False, False, False, True, False]
