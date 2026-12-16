# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rebound==4.6.0"]
# ///
"""Independent IAS15 force, contact root, remnant and host-recoil checks."""

import json
import math
import subprocess
import rebound

ME = 3.0034896e-6
AU = 1.495978707e13


def rows(data):
    return [data[i : i + 10] for i in range(0, len(data), 10)]


def model(initial, drag):
    sim = rebound.Simulation()
    sim.G = 4 * math.pi**2
    sim.integrator = "ias15"
    sim.ri_ias15.epsilon = 1e-11
    sim.dt = 1e-4
    sim.add(m=1)
    for _, _, mass, _, x, y, z, u, v, w in initial:
        sim.add(m=mass * ME, x=x, y=y, z=z, vx=u, vy=v, vz=w)
    sim.N_active = 1 + sum(r[1] in (0, 2) for r in initial)
    sim.testparticle_type = 1
    assert all(r[1] in (1, 3) for r in initial[sim.N_active - 1 :])

    def force(ptr):
        s = ptr.contents
        parts = s.particles
        h = parts[0]
        for j in range(s.N_active, s.N):
            p = parts[j]
            x, y, z = p.x - h.x, p.y - h.y, p.z - h.z
            r = math.hypot(x, y)
            hgas = 0.045 * r**1.25
            rho = (
                3
                * 2.0e-9
                * (160 / 240)
                * (7 / 10)
                * r ** (-11 / 4)
                * math.exp(-((z / hgas) ** 2))
            )
            omega = math.sqrt(s.G * h.m * (1 - 2 * 0.0019 * r**0.5) / r**3)
            ux, uy, uz = p.vx - h.vx + omega * y, p.vy - h.vy - omega * x, p.vz - h.vz
            planetesimal = (
                4 * math.pi / 3 * 1e6**3 * (3 if initial[j - 1][1] == 1 else 2)
            )
            k = (
                math.pi
                * 1e6**2
                * rho
                * AU
                / (2 * planetesimal)
                * math.hypot(ux, uy, uz)
            )
            p.ax -= k * ux
            p.ay -= k * uy
            p.az -= k * uz

    if drag:
        sim.force_is_velocity_dependent = 1
        sim.additional_forces = force
    return sim, force


def radius(p):
    if p[1] in (1, 3):
        return 1e6 / AU
    density = 2 if p[1] == 2 else 3
    return (3 * p[2] * 5.9722e27 / (4 * math.pi * density)) ** (1 / 3) / AU


def compare(case):
    name = case["name"]
    initial = rows(case["start"])
    sim, callback = model(initial, case["drag"])
    epochs = None
    if name in ("capture", "coalescence", "sink"):
        i, j = (0, 1) if name == "sink" else (1, 2)
        surface = 0.1 if i == 0 else sum(map(radius, initial))

        def separation(s):
            return math.dist(s.particles[i].xyz, s.particles[j].xyz)

        while separation(sim) > surface:
            before = sim.copy()
            sim.step()
            assert sim.t < case["years"]
        # Copies need the Python callback reattached.
        lo, hi = before.t, sim.t
        for _ in range(40):
            probe = before.copy()
            probe.additional_forces = callback
            mid = (lo + hi) / 2
            probe.integrate(mid)
            if separation(probe) > surface:
                lo = mid
            else:
                hi = mid
        before.additional_forces = callback
        before.integrate(hi)
        epochs = hi
        a, b = before.particles[i], before.particles[j]
        impact_speed = math.dist(a.vxyz, b.vxyz)
        combined = a.m + b.m
        com = [
            (a.m * x + b.m * y) / combined
            for x, y in zip(a.xyz + a.vxyz, b.xyz + b.vxyz)
        ]
        if i:
            star = before.particles[0]
            sim = rebound.Simulation()
            sim.G = math.tau**2
            sim.integrator = "ias15"
            sim.t = hi
            sim.add(
                m=1, x=star.x, y=star.y, z=star.z, vx=star.vx, vy=star.vy, vz=star.vz
            )
            sim.add(
                m=combined,
                x=com[0],
                y=com[1],
                z=com[2],
                vx=com[3],
                vy=com[4],
                vz=com[5],
            )
    if name != "sink":
        sim.integrate(case["years"])
    errors = []
    for actual in case["series"]:
        position = velocity = timing = 0.0
        if epochs is not None:
            assert len(actual["events"]) == 8
            timing = abs(epochs - actual["events"][0])
            assert abs(actual["events"][6] - surface) < 1e-11
            assert abs(actual["events"][7] - impact_speed) < 0.02
            assert actual["events"][1] == i and actual["events"][2] == j
        else:
            assert not actual["events"]
        if name == "sink":
            assert actual["gain"] == initial[0][2] and not actual["rows"]
        else:
            assert len(actual["rows"]) == 10 * (sim.N - 1)
            for index, row in enumerate(rows(actual["rows"]), 1):
                p = sim.particles[index] - sim.particles[0]
                assert abs(sim.particles[index].m / ME - row[2]) < 1e-12
                position = max(position, math.dist(row[4:7], p.xyz))
                velocity = max(velocity, math.dist(row[7:], p.vxyz))
        errors.append([position, velocity, timing])
    print(
        name,
        "max |dr| AU, |dv| AU/yr, |dt| yr by step:",
        [" ".join(f"{x:.3g}" for x in row) for row in errors],
        flush=True,
    )
    return errors


cases = json.loads(subprocess.check_output(["node", "tests/solids.mjs"]))
for case in cases:
    errors = compare(case)
    fine = errors[-1]
    assert fine[0] < 1e-8 and fine[1] < 1e-7 and fine[2] < 5e-9
    if case["name"] in ("mixed", "no drag", "rocks and ice"):
        for coarse, refined in zip(errors, errors[1:]):
            assert 3.4 < coarse[0] / refined[0] < 4.6
    elif case["name"] == "full":
        assert len(case["start"]) == 48030
        assert errors[0][0] < 5e-8 and fine[0] < errors[0][0] / 2
    else:
        assert fine[2] < errors[0][2] / 3
