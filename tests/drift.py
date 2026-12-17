# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["rebound==4.6.0"]
# ///
"""Compare isolated Lab orbits, IAS15 and the circular torque prediction."""

import argparse
import concurrent.futures
import csv
import ctypes
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
import rebound

AU = 1.495978707e13
ME = 3.0034896e-6
G = math.tau**2
SINK = 0.1


def speed(a, m, density):
    # Positive inward rate. d(sqrt(mu*a))/dt = -a K |u| u
    v = math.sqrt(G * (1 + m * ME) / a)
    gas = math.sqrt(G * (1 - 2 * 0.0019 * math.sqrt(a)) / a)
    k = 3 * AU * 2.8e-9 * a ** (-2.75) / (8 * density * 1e6)
    return 2 * a * k * (v - gas) ** 2 / v


def drift_time(a, b, m, density):
    # Composite Simpson quadrature over semimajor axis.
    h = (a - b) / 256
    return (
        h
        / 3
        * math.fsum(
            (1 if i in (0, 256) else 2 if i % 2 == 0 else 4)
            / speed(b + i * h, m, density)
            for i in range(257)
        )
    )


def predicted(a, t, m, density):
    lo, hi = SINK, a
    for _ in range(50):
        x = (lo + hi) / 2
        if drift_time(a, x, m, density) > t:
            lo = x
        else:
            hi = x
    return hi


def initial(a, cls, e=0.0, inc=0.0, phase=0.0):
    m = 0.0025 if cls == 1 else 0.01
    sim = rebound.Simulation()
    sim.G = G
    sim.add(m=1)
    sim.add(m=m * ME, a=a, e=e, inc=inc, f=phase)
    p = sim.particles[1]
    return [1, cls, m, 0 if cls == 1 else m, *p.xyz, *p.vxyz]


def axis(row):
    return 1 / (
        2 / math.hypot(*row[4:7]) - math.hypot(*row[7:]) ** 2 / (G * (1 + ME * row[2]))
    )


def reference(lib, row, times, sink=False):
    sim = rebound.Simulation()
    sim.G = G
    sim.add(m=1)
    _, cls, m, _, x, y, z, u, v, w = row
    sim.add(m=m * ME, x=x, y=y, z=z, vx=u, vy=v, vz=w)
    sim.integrator = "ias15"
    sim.ri_ias15.epsilon = 1e-10
    sim.dt = 1e-5
    sim.force_is_velocity_dependent = 1
    # Pass the compiled force directly. Avoid a Python call per IAS15 iteration.
    callback = ctypes.CFUNCTYPE(None, ctypes.POINTER(rebound.Simulation))
    fn = callback(("rocky" if cls == 1 else "icy", lib))
    sim.additional_forces = fn
    if sink:

        def gap(s):
            return math.dist(s.particles[0].xyz, s.particles[1].xyz) - SINK

        sim.exit_min_distance = SINK
        try:
            sim.integrate(times[0])
        except rebound.Encounter:
            pass
        else:
            raise AssertionError("IAS15 failed to enter the sink")
        assert gap(sim) < 0
        sim.exit_min_distance = 0
        lo, hi = sim.t - sim.dt_last_done, sim.t
        # Integrate back within the crossing step from the saved right endpoint.
        for _ in range(35):
            mid = (lo + hi) / 2
            probe = sim.copy()
            probe.additional_forces = fn
            probe.integrate(mid)
            if gap(probe) > 0:
                lo = mid
            else:
                hi = mid
        return hi
    output = []
    for t in times:
        sim.integrate(t)
        p = sim.particles[1] - sim.particles[0]
        output.append([*row[:4], *p.xyz, *p.vxyz])
    return output


def lab(row, times, days):
    text = subprocess.check_output(
        ["target/release/examples/drift"],
        input=json.dumps(dict(row=row, times=times, days=days)),
        text=True,
        env={**os.environ, "RAYON_NUM_THREADS": "1"},
    )
    return [json.loads(line) for line in text.splitlines()]


def check(args):
    libpath, a, cls, years, e, inc = args
    row = initial(a, cls, e, inc, 0.8 if inc else 0)
    density = 3 if cls == 1 else 2
    times = [
        t for t in (1, 100, 1000, 10000, 25000, 50000, 75000, 100000) if t <= years
    ]
    ref = reference(ctypes.CDLL(libpath), row, times)
    data = []
    for days in (8, 4, 2):
        actual = lab(row, times, days)
        assert len(actual) == len(times)
        for t, q, r in zip(times, ref, actual):
            assert not r["events"] and r["gain"] == 0
            calc = predicted(a, t, row[2], density) if not e else None
            data.append(
                dict(
                    a0=a,
                    density=density,
                    e=e,
                    inc=inc,
                    years=t,
                    days=days,
                    lab=axis(r["rows"]),
                    ias15=axis(q),
                    circular=calc,
                )
            )
    print(json.dumps(data[-1]), flush=True)
    return data


def follow(lib, directory, output):
    """Remove all perturbers, retaining the final innermost packet's initial state."""
    last = json.loads((directory / "disk.json").read_bytes())
    assert last["years"] == 100000 and last["settings"]["drag"]

    def split(a):
        return [a[i : i + 10] for i in range(0, len(a), 10)]

    inner = min(
        (r for r in split(last["rows"]) if r[1] % 2), key=lambda r: math.hypot(*r[4:7])
    )
    times = list(range(0, 100001, 1000))
    history = []
    for t in times:
        p = json.loads((directory / "profiles" / (str(t) + ".json")).read_bytes())
        assert p["years"] == t and p["star"] == 0
        history.append(next(r for r in split(p["rows"]) if r[0] == inner[0]))
    row = history[0]
    assert history[-1] == inner
    density = 3 if row[1] == 1 else 2
    days = last["settings"]["days"]
    isolated = [row] + reference(lib, row, times[1:])
    measured = [row] + [r["rows"] for r in lab(row, times[1:], days)]
    with output.open("w") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(
            [
                "seed",
                "cap_days",
                "packet_id",
                "yr",
                "r_AU",
                "a_AU",
                "e",
                "q_AU",
                "isolated_ias15_a_AU",
                "isolated_lab_a_AU",
                "circular_a_AU",
            ]
        )
        for t, body, ias, actual in zip(
            times, history, isolated, measured, strict=True
        ):
            a = axis(body)
            r = math.hypot(*body[4:7])
            rv = sum(x * v for x, v in zip(body[4:7], body[7:]))
            e = math.hypot(1 - r / a, rv / math.sqrt(a * G * (1 + ME * body[2])))
            assert abs(axis(ias) - axis(actual)) < 1e-6
            writer.writerow(
                [
                    last["settings"]["seed"],
                    days,
                    int(row[0]),
                    t,
                    r,
                    a,
                    e,
                    a * (1 - e),
                    axis(ias),
                    axis(actual),
                    predicted(axis(row), t, row[2], density),
                ]
            )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--long", action="store_true")
    parser.add_argument(
        "--follow",
        type=Path,
        help="Compare innermost final packet with its isolated control",
    )
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if args.follow and not args.out:
        parser.error("--follow requires a CSV path via --out")
    subprocess.run(
        ["cargo", "build", "--locked", "--release", "--example", "drift"], check=True
    )
    year = 100000 if args.long else 100
    tests = [
        (0.4, 1, year, 0, 0),
        (1.0, 1, year, 0, 0),
        (3.0, 3, year, 0, 0),
        (0.4, 1, year, 0.01, 0.005),
        (1.0, 3, year, 0.08, 0.045),
    ]
    with tempfile.TemporaryDirectory() as root:
        lib = Path(root) / "force.so"
        subprocess.run(
            [
                "cc",
                "-O3",
                "-fPIC",
                "-shared",
                "-I" + str(Path(rebound.__file__).parent),
                "tests/drag.c",
                "-lm",
                "-o",
                lib,
            ],
            check=True,
        )
        if args.follow:
            follow(ctypes.CDLL(str(lib)), args.follow, args.out)
            return
        near = initial(0.10001, 1)
        crossing = reference(ctypes.CDLL(str(lib)), near, [5], True)
        sink = []
        for days in (8, 4, 2):
            result = lab(near, [5], days)[0]
            assert not result["rows"] and result["gain"] == near[2]
            hit = result["events"]
            assert len(hit) == 8 and hit[1] == 0 and abs(hit[6] - SINK) < 1e-11
            sink.append(dict(days=days, lab=hit[0], ias15=crossing))
        errors = [abs(x["lab"] - x["ias15"]) for x in sink]
        assert (
            errors[0] < 5e-4 and errors[2] < 3e-6 and errors[0] > errors[1] > errors[2]
        )
        print("Drag crossing", sink, flush=True)
        with concurrent.futures.ProcessPoolExecutor(max_workers=3) as pool:
            runs = list(pool.map(check, [(str(lib), *test) for test in tests]))
    results = sum(runs, [])
    to_sink = []
    if args.long:
        for days in (8, 4, 2):
            r = lab(initial(0.4, 1), [100000, 230000], days)
            assert len(r) == 2 and not r[0]["events"] and r[1]["gain"] == 0.0025
            time = r[1]["events"][0]
            prediction = drift_time(0.4, SINK, 0.0025, 3)
            assert abs(time - prediction) < 0.1
            to_sink.append(dict(days=days, lab=time, circular=prediction))
    for a in (0.4, 1.0, 3.0):
        print(
            a,
            "AU to sink (yr)",
            drift_time(a, SINK, 0.01 if a == 3 else 0.0025, 2 if a == 3 else 3),
        )
    for r in results:
        if r["circular"] is not None:
            loss = r["a0"] - r["ias15"]
            assert loss > 0 and abs(r["circular"] - r["ias15"]) < 1e-11 + 1e-4 * loss, r
            assert abs(r["lab"] - r["ias15"]) < 1e-11 + 1e-4 * loss, r
        else:
            assert abs(r["lab"] - r["ias15"]) < 5e-6, r

    if args.out:
        args.out.write_text(
            json.dumps(dict(orbits=results, sink=sink, crossing=to_sink), indent=2)
            + "\n"
        )


if __name__ == "__main__":
    main()
