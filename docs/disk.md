# Pre-migration disk evolution

[Open the disk workspace](https://accreto-lab.tre.systems/evolution.html) · [Table 2 in Fogg & Nelson (2005)](https://arxiv.org/pdf/astro-ph/0507180#page=6) · [Statistical CSV](table2.csv) · [Direct ensemble and drift controls](ensemble.md)

The target is the state of the solids immediately **before** giant insertion. Lab uses the [zone masses and counts](research.md#unevolved-solids) from Table 1. The zone counts give 4,728 super-planetesimals despite a printed total of 4,278. Each realization starts with 24.81 M⊕ and 75 protoplanets orbiting 1 M☉. Ages count forward from this draw, with no offset for the nominal age of the nebula. No published outcome enters either evolution kernel.

## Scenario I at 100,000 years

[View this disk in the browser](https://accreto-lab.tre.systems/evolution?scenario=I) · [Checkpoint and transfer ledger](../web/scenario-i.json) · [Comparison CSV](scenario-i.csv)

This is a direct integration of all 4,803 initial solids with seed 2005. The native Rust hybrid solver uses an eight-day outer cap, gas drag, inelastic mergers and 100 yr output boundaries. It reaches exactly 100,000 orbital years in 4,583,724 accepted steps plus local encounter substeps. The giant is absent. Differences use the rounded [Table 2 entries](https://arxiv.org/pdf/astro-ph/0507180#page=6).

| Quantity | Paper | Lab | Lab − paper |
| --- | ---: | ---: | ---: |
| Solid mass (M⊕) | 24.4 | 24.81 | +0.41 |
| Largest protoplanet (M⊕) | 0.22 | 0.40 | +0.18 |
| Protoplanets | 56 | 56 | 0 |
| Super-planetesimals | 3,863 | 3,851 | −12 |
| Protoplanet mass fraction | 0.20 | 0.198710 | −0.001290 |

**The surviving counts and mass fraction are close. The mass loss and largest body differ substantially.** There are 19 protoplanet mergers and 877 packet captures. No mass enters the stellar sink. All survivors are bound at the endpoint, with the smallest osculating semi-major axis at 0.278 AU. The solid-plus-star mass residual is 1.13 × 10⁻¹² M⊕. The largest body has about 82% more mass than the paper's largest protoplanet. Agreement in the total fraction can therefore conceal a different distribution of mass among bodies.

This comparison uses one independently drawn disk. The published phases are unknown and the integrators differ. The [direct ensemble](ensemble.md) measures the spread across ten seeds and the effects of reducing the step cap over the full 100,000 years. The [drift controls](ensemble.md#stellar-accretion-and-drift) test how quickly isolated material can reach the star.

## Statistical comparison across all five ages

Each cell below gives **paper / statistical mean**. The statistical calculation uses eight independent initial seeds (2005–2012) and 250 yr updates. Each seed follows one disk through all five ages. The published scenarios use five disk instances. The original phases are unavailable. The mean estimates describe a different model with fixed protoplanet orbits.

| Scenario | Age (Myr) | Solids (M⊕) | Largest protoplanet (M⊕) | Protoplanets | Super-planetesimals | Protoplanet mass fraction |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| I | 0.10 | 24.4 / 24.81 | 0.22 / 0.161 | 56 / 75 | 3,863 / 4,195.5 | 0.20 / 0.164 |
| II | 0.25 | 23.7 / 24.64 | 0.33 / 0.250 | 51 / 75 | 3,312 / 3,661.5 | 0.24 / 0.220 |
| III | 0.50 | 22.9 / 24.03 | 0.52 / 0.303 | 40 / 75 | 2,660 / 2,901.3 | 0.32 / 0.292 |
| IV | 1.00 | 20.6 / 23.88 | 0.91 / 0.373 | 29 / 75 | 1,341 / 2,232.9 | 0.51 / 0.378 |
| V | 3.00 | 14.6 / 23.80 | 1.28 / 0.653 | 19 / 75 | 499 / 615.3 | 0.70 / 0.766 |

**The statistical approximation fails to reproduce Table 2.** At 3 Myr the retained mass is 23.796 ± 0.287 M⊕ and the largest protoplanet is 0.653 ± 0.168 M⊕ (sample standard deviations across seeds). The model loses only 1.014 M⊕ on average. It also underestimates growth of the most massive bodies. Its mean protoplanet fraction first exceeds 0.5 at a later sampled epoch. At 3 Myr the packet count varies widely (615 ± 363). An apparent agreement in a single count or fraction is insufficient.

Halving the update interval from 500 to 250 yr changes the mean final solid mass by −0.032 M⊕ and the mean largest mass by −0.006 M⊕. These differences are small compared with the discrepancies. Missing embryo mergers, gravitational scattering, changes in feeding zones and equilibrium assumptions can all affect the comparison. This check does not isolate a single cause. The two intervals share seeds and are paired tests, giving eight realizations per interval.

To reproduce the [80 rows](table2.csv), build the release WebAssembly with `npm run build` and run `node scripts/table2.mjs > table2.csv`. The browser defaults to a single realization with seed 2005 and a 500 yr update, so its values differ from the ensemble means. CSV deltas are Lab minus paper. The field f_proto divides mass in protoplanets by remaining solid mass.

## Direct integration

The [Rust kernel](../src/solids.rs) converts the Table 1 mean anomalies by solving Kepler’s equation. Positions and velocities are host-relative in AU and yr, G = 4π² in solar units and 1 M⊕ = 3.0034896 × 10⁻⁶ M☉. The host feels every solid. Protoplanets feel each other and every super-planetesimal. Super-planetesimals feel protoplanets and the host. The acceleration of the host contributes the indirect term in both classes. There is no softening.

[Equations 3–4](https://arxiv.org/pdf/astro-ph/0507180#page=3) and [8–9](https://arxiv.org/pdf/astro-ph/0507180#page=4) set the drag law. Lab uses instantaneous cylindrical radius R in AU and height z above the initial XY plane.

    h = 0.045 R^(5/4) AU
    ρ_g = 2.8 × 10⁻⁹ R^(−11/4) exp[−(z/h)²] g cm⁻³
    v_g = √(1 − 0.0038 √R) v_K in the prograde azimuthal direction
    u = v − v_g
    a_drag = −3 C_D ρ_g |u| u / (8 ρ_s r_pl)

The static gas normalization uses f_neb = 3, f_gas = 160 and Σ₁ = 7 g cm⁻². Only packets experience gas drag. C_D = 1, r_pl = 10 km and the bulk density is 3 g cm⁻³ for rocky material or 2 g cm⁻³ for ice. Each packet exerts gravity with its full mass. The drag and contact radius represent one physical planetesimal. The physical radius of a protoplanet follows from its volume using 5.9722 × 10²⁷ g per Earth mass and 1.495978707 × 10¹³ cm per AU.

### Shared adaptive stepping

The split step applies a half drag update, a half gravitational perturbation kick, a Kepler drift about the star, a half kick at the new positions and a half drag update. Each drag substep solves the frozen-position quadratic law analytically. Universal variables handle the Kepler drift. The shared adaptive cap is at most eight days (365.25 days per model year). The solver limits the step to 0.2 of the pair crossing and dynamical times, tightening to 0.035 inside the Hill sphere for separations below 0.1 AU. An additional cap applies near the host, at high speeds and for orbits whose energy and angular momentum allow passage through 0.12 AU. This guard limits the step even when both ends of a proposed drift lie outside the 0.1 AU sink. Reducing the day cap also tightens the encounter limits in proportion to its square root. This variable-step splitting differs from Mercury 6. It has no claim of long-term symplectic accuracy.

At potential contact Lab checks radial turning points and bisects partial steps to locate the first inward crossing. Very shallow grazes and multiple extrema within a step can be missed. Collisions conserve mass and linear momentum and combine material volumes. The remnant retains the first protoplanet ID. No fragmentation, spin tracking or mutual packet collisions occur. The host absorbs material at 0.1 AU and the remaining coordinates shift with the host. There is no outer removal criterion. The mass budget counts all surviving bodies, including any unbound ones. The plot shows bound orbits. Gas drag and mergers both change mechanical energy.

### Hybrid stepping

The [hybrid solver](../src/solids/hybrid.rs) uses a second-order split with an outer cap of up to eight days. It evaluates all protoplanet–protoplanet and protoplanet–packet interactions without softening. A packet's contribution to the protoplanets is summed in blocks of 256, reduced in index order. There is a single host recoil term. Acceleration at the right endpoint is reusable at the next left endpoint because it depends on positions and masses alone. Restarts recompute it. An outer step count includes any accepted subdivisions and shared replay steps. It excludes local substeps.

The encounter scheme uses a smooth force partition, related to [hybrid integration methods](https://arxiv.org/abs/1903.04972). The details matter when comparing with Mercury.

1. For each body, let B be the maximum of 1.2% of its distance to the star, four physical radii and three outer steps times the magnitude of its velocity relative to local circular flow. For each interacting pair take R = max(5 Hill radii, B₁ + B₂). The Hill scale uses the first protoplanet's stellar distance and the sum of the pair masses. R stays fixed through an outer step. Pairs within 2R form connected groups.
2. At separation d let x = clamp(2 − 2d/R, 0, 1). The local fraction of pair acceleration is x³(10 − 15x + 6x²). The two outer half kicks use the complement. The local solve applies the short force, Kepler drifts and drag. No part of the pair force is dropped. Outside groups the ordinary Kepler split applies.
3. Local steps use at most 0.12 times the pair crossing and dynamical times, tightened to 0.02 inside the Hill sphere. Reducing the day cap tightens these factors by the square root of the cap divided by eight days. Additional limits cover fast or near-star orbits. Potential impacts roll back the outer trial. The solver recursively halves the interval down to 0.00002 yr, or immediately switches to shared integration for fewer than 128 bodies. The shared solver locates contact and applies the transfer. A bound pair with osculating period shorter than the outer interval can make repeated close passes. Inside the 4% contact guard the local solver checks the closest linear approach after the first half kick. During a Kepler drift, if the two accelerations have magnitudes at most A, their relative displacement from this line is at most A Δt². Lab uses the stellar acceleration at the sink, or at half the smaller starting radius if a displacement bound proves both remain outside it. Only a clear miss bypasses replay.
4. The projected search uses inclusive integer XY cell bounds, padded by the encounter distances. A 192-cell axis at 16 cells/AU saturates at the edges. This admits additional candidates. The same three-dimensional f64 distance test rejects them on both backends. All protoplanet pairs are always tested. This search is conservative for the specified 2R test at the beginning of a step. It cannot guarantee that the dynamical guard captures every trajectory between endpoints. Rapid deflections, grazing encounters and output times can change the outcome. The step selection and dissipation preclude a claim of long-term symplectic accuracy.

### Where WebGPU helps

[WGSL floating-point types](https://www.w3.org/TR/WGSL/#floating-point-types) do not provide the double precision used for the dynamics. The [WebGPU kernel](../web/encounters.wgsl) therefore operates only on packed integer rectangles. It produces three 32-bit candidate masks per packet. [The worker](../web/encounters.js) compares every bit with an independent Rust sweep at calibration, on the first accelerated step, after population changes and every 32 accelerated steps. A disagreement or device failure switches to the CPU before the affected step advances. Auto skips calibration below 32 nominal steps and otherwise includes transfers and mapping in its timing. The JSON records the backend, local calibration and check counts. The explicit WebGPU option is useful for testing a device.

Firefox on the test Mac returns identical Cartesian values for all 4,803 solids after three steps with both searches. The GPU round trip costs about 100 ms per search versus about 0.2 ms on the CPU in this test. Auto favours the CPU here. The measured speedup comes from local substeps, reuse of endpoint forces and, on native builds, CPU parallelism. Hardware and browser scheduling affect these timings.

### Native runs

Run the same Rust solver with multiple CPU threads for a long integration. The directory is the restart identity. Use a different directory for a new seed, step cap or independent experiment.

```sh
RAYON_NUM_THREADS=8 cargo run --locked --release --example scenario -- target/scenario-I 100000 2005 8
node scripts/scenario.mjs target/scenario-I/disk.json target/scenario-I.json
```

The runner replaces `disk.json` atomically at 100 yr boundaries and the endpoint. Repeating the command resumes the latest saved state. The progress columns are year, accepted steps, solid mass, largest mass, protoplanets, packets, protoplanet fraction and wall seconds for this invocation. The converter checks all sampled censuses against the transfer ledger, prints measured values and signed differences at matching Table 2 ages, and writes a browser checkpoint. A standalone conversion stores RMS eccentricities at the terminal state. The [ensemble](ensemble.md) also records them at each 1,000 yr profile. The browser can continue this state. Transcendental functions and rounding can differ between native and WebAssembly builds, so the same seed need not yield the same sequence of mergers.

The 38,900 yr restart is a check on deterministic reductions and handoff. On Apple silicon with Rust 1.96.0, independent five- and eight-thread runs yield byte-identical native files with SHA-256 `db103d64d75b70cc1d8940737440002c82c76b59569ce8cc501a355a82ba370b`. This is a reproducibility check on one platform. It does not constrain long-term trajectory error.

**Restart and output.** Pause a direct run to save a JSON checkpoint. Restore it with **Open direct checkpoint**. It includes the Cartesian rows, clock correction, seed, build, input settings, stellar gain, sampled history and transfer records. The transfer ledger uses receiver ID zero for the star and tracks original icy-zone material by mass. The input IDs and ledger must account for the initial population. The CSV includes RMS eccentricities by class, using equal weight per body. A split at an extra requested output time can change the step sequence. Record the output schedule and build when comparing runs. Calculations run in a local worker and cease if the page closes.

## Direct checks

[The reference suite](../tests/solids.py) sends the same initial rows to release WebAssembly and REBOUND 4.6.0 IAS15 (ε = 10⁻¹¹). The star and protoplanets are active. [REBOUND type 1 particles](https://rebound.hanno-rein.de/simulation/variables/) exert backreaction without mutual gravity. Python implements the drag independently using the physical planetesimal mass. IAS15 brackets contact from its own steps. The reference constructs the momentum-conserving remnant and continues its orbit.

| Fixture | Duration | Finest step cap | Maximum endpoint position difference (AU) | Event time difference (yr) |
| --- | ---: | ---: | ---: | ---: |
| 4,803 solids | 1 day | 0.5 d | 1.10 × 10⁻⁹ | — |
| 3 protoplanets + 2 packets | 1 yr | 0.5 d | 1.80 × 10⁻⁹ | — |
| Same initial state, drag off | 1 yr | 0.5 d | 3.71 × 10⁻¹¹ | — |
| Rocky and icy packets | 1 yr | 0.5 d | 1.80 × 10⁻⁹ | — |
| Packet capture | 0.0012 yr | 0.5 d | 3.78 × 10⁻¹⁵ | 6.33 × 10⁻¹¹ |
| Two protoplanets | 0.0012 yr | 0.5 d | 2.16 × 10⁻¹⁵ | 1.99 × 10⁻¹⁰ |
| Stellar sink | 0.0006 yr | 0.125 d | no survivor | 1.70 × 10⁻⁹ |

The one-year position differences fall by approximately four on each halving from 2 to 1 to 0.5 days. CI checks absolute errors, convergence, the first impact, mass transfer and the surviving body's state. The [disk tests](../tests/solids.test.mjs) also check phase conversion, composition, exact restart between steps, seeded replay and packet accounting.

### Hybrid checks

The [REBOUND tests](../tests/solids.py) use the same Cartesian inputs, independent force law and event fixtures for both solvers. A non-colliding passage inside the Hill sphere exercises local subdivision. The full-disk checks below use all 4,803 initial bodies at seed 2005. Values are maximum Euclidean position differences in AU over surviving bodies at the specified epoch.

| Duration | 8 d | 4 d | 2 d | 1 d | 0.5 d |
| --- | ---: | ---: | ---: | ---: | ---: |
| 8 days | 7.04e−7 | 2.33e−7 | 1.03e−7 | 2.70e−8 | 1.56e−8 |
| 32 days | 1.68e−6 | 8.20e−7 | 2.35e−7 | 6.13e−8 | 2.67e−8 |
| 1 yr, hybrid | 1.23e−4 | 4.22e−5 | 2.90e−5 | 1.72e−5 | 8.78e−6 |
| 1 yr, shared | 4.97e−4 | 2.46e−4 | 1.19e−4 | 5.89e−5 | 2.38e−5 |

At one year the largest hybrid velocity difference from IAS15 is 0.00222 AU/yr with the eight-day cap and 0.000114 AU/yr at half a day. The largest position differences exceed the physical radius of an embryo at some resolutions. Do not infer the identity or time of a later collision from these short checks.

The flyby position difference decreases from 8.84e−10 to 1.38e−11 AU between caps of 8 and 0.125 days. For a bound packet with nominal periapsis 2% above the contact radius, both solvers in the IAS15 comparison resolve a miss. The hybrid solver completes 1.4 periods in one outer interval. Its position difference from IAS15 decreases from 1.10e−8 to 7.19e−10 AU between eight days and half a day. Moving periapsis to 2% below the surface produces a merger. The event time difference falls from 9.21e−8 to 5.66e−9 yr.

The hybrid one-day full-disk difference at 0.5 d is 2.01e−9 AU. The shared and hybrid methods use different internal step sequences. Run `uv run tests/solids.py --long` after `npm run build` for the extended checks. IAS15 supplies short reference trajectories. It does not independently integrate the entire 100,000 yr realization.

A separate check starts both solvers at the [measured 100,000 yr checkpoint](../web/scenario-i.json) with all 3,907 survivors and advances eight more days. The largest position difference from IAS15 is 3.03e−6 AU for one eight-day outer step, 7.53e−7 at four days, 1.86e−7 at two days, 4.63e−8 at one day and 1.16e−8 at half a day. The corresponding velocity differences at eight days and half a day are 1.36e−4 and 5.30e−7 AU/yr. This checks local integration on the evolved state. The continuation is separate from the published comparison. Reproduce it with `uv run tests/solids.py --checkpoint web/scenario-i.json`.

With drag and mergers disabled, the [conservation check](../tests/hybrid.test.mjs) samples the full disk every tenth of a year for a year. Maximum fractional barycentric energy and angular momentum errors are 2.85e−10 and 2.03e−10 at eight days, and 5.69e−12 and 3.44e−12 at one day. Potential energy excludes packet–packet terms. Small global errors cannot establish the accuracy of an individual encounter.

For seed 2005, annual output boundaries and eight-day caps, 200 yr of release WebAssembly take 22.2 s with hybrid stepping (9,229 accepted steps) and 439.7 s with shared stepping (88,992 steps) on an Apple M1 Max. These are separate local timings. The two runs record two and zero transfers respectively. Differences in encounter outcomes underscore the need for step refinement, fixed output schedules and multiple seeds. The Scenario I run uses 100 yr boundaries.

### Sensitivity to step size

All three native calculations start from seed 2005 with drag, mergers and 100 yr output boundaries. The table compares independent step refinements at 10,000 yr. All retain 24.81 M⊕.

| Maximum step | Largest (M⊕) | Protoplanets | Packets | Protoplanet fraction |
| --- | ---: | ---: | ---: | ---: |
| 8 days | 0.11 | 67 | 4,547 | 0.122531 |
| 4 days | 0.13 | 68 | 4,545 | 0.123337 |
| 2 days | 0.13 | 69 | 4,563 | 0.122733 |

The mass fraction spans 0.00081. The number of surviving packets changes non-monotonically, and the largest body is 0.02 M⊕ smaller in the eight-day run. None of these figures provides an uncertainty estimate at 100,000 yr. The [100,000 yr ensemble](ensemble.md) evaluates step sensitivity at the comparison epoch. To repeat the refinements use the native command with arguments `target/four-day 10000 2005 4` and `target/two-day 10000 2005 2`.

## Statistical calculation

The [separate rate model](../src/growth.rs) applies [Thommes, Duncan & Levison (2003), equations 7–9](https://arxiv.org/pdf/astro-ph/0303269#page=5) and [equation 25](https://arxiv.org/pdf/astro-ph/0303269#page=9) to the same initial masses and axes. No orbital phases evolve. There are no embryo mergers, scattering, resonances or changes to the central potential. This is a reduced comparison and has no independent IAS15 validation.

- The feeding zone has width eight Hill radii centred on each fixed protoplanet. For each packet, the closest eligible of the two radially adjacent protoplanets supplies the rate. In that annulus, setting the stirring and damping times equal gives e⁵ = 40 a² Ω (M/M★)² T_gas / area. Here T_gas is the inverse of the midplane quadratic drag coefficient times Keplerian speed. Outside a zone, eccentricity damps without stirring.
- Equation 25 gives radial drift with i = e/2, α = 11/4 and the fractional headwind from the gas profile. The step advances a^(9/4), which is linear in time for cold circular particles in the small-headwind limit. The inner sink takes precedence when drift crosses 0.1 AU in the same interval as a capture.
- Dividing the equation 7 accretion rate by the packet mass in a uniform annulus gives the per-packet hazard 6π √(G/M★) M R_core / (area √a e²). Each packet draws one exponential threshold from PCG32, stream 54, with the initial seed XOR 0xa8ce77ed. Crossing this threshold transfers the full packet mass and its ice component. Rates are frozen over each interval. Event times refer to interval ends.
- The fixed feeding centres, annulus width, discrete sampling and lack of scattering are modelling choices. This calculation cannot initialize a giant passage from Cartesian orbits. A test of the published outcomes requires independent directly evolved disks, convergence checks, phase ensembles and a subsequent migration calculation.
