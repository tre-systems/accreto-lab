# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rebound==4.6.0"]
# ///
"""Independent implementation of Eq. 6 as a velocity-dependent REBOUND force."""

import math
import subprocess
import json
import rebound


def type_ii(pointer):
    sim = pointer.contents
    host, giant = sim.particles[0], sim.particles[1]
    relative = giant - host
    tau = 237000 * (giant.orbit(primary=host).a / 5) ** 1.5
    r, v = relative.xyz, relative.vxyz
    radial = sum(x * y for x, y in zip(r, v)) / sum(x * x for x in r)
    giant.ax -= (v[0] / 2 + 50 * radial * r[0]) / tau
    giant.ay -= (v[1] / 2 + 50 * radial * r[1]) / tau
    giant.az -= (v[2] / 2 + 50 * (radial * r[2] + v[2])) / tau


def check(case):
    sim = rebound.Simulation()
    sim.G = math.tau**2
    for m, x, y, z, vx, vy, vz in case["state"]["rows"]:
        sim.add(m=m, x=x, y=y, z=z, vx=vx, vy=vy, vz=vz)
    sim.integrator = "ias15"
    sim.ri_ias15.epsilon = 1e-11
    sim.force_is_velocity_dependent = 1
    sim.additional_forces = type_ii
    energy = sim.energy()
    angular = list(sim.angular_momentum())
    errors = [0.0] * 4
    for frame in case["samples"]:
        if frame["t"]:
            sim.integrate(frame["t"])
        for row, p in zip(frame["rows"], sim.particles, strict=True):
            errors[0] = max(errors[0], math.dist(row[1:4], p.xyz))
        axis = sim.particles[1].orbit(primary=sim.particles[0]).a
        errors[1] = max(errors[1], abs(frame["a"] - axis))
        errors[2] = max(
            errors[2], abs((sim.energy() - energy - frame["work"]) / energy)
        )
        torque = [x - y for x, y in zip(sim.angular_momentum(), angular)]
        errors[3] = max(
            errors[3], math.dist(torque, frame["impulse"]) / math.hypot(*angular)
        )
    print(
        case["state"]["name"],
        "1000 yr: max errors r, a, W/|E0|, impulse/|L0|",
        *(f"{x:.4g}" for x in errors),
    )
    assert frame["t"] == 1000 and frame["a"] < 4.99
    assert errors[0] < 1e-7 and max(errors[1:]) < 1e-9


for case in json.loads(subprocess.check_output(["node", "tests/migration.mjs"])):
    check(case)
