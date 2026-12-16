# Pre-migration disk evolution

[Open the disk workspace](https://accreto-lab.tre.systems/evolution.html) · [Table 2 in Fogg & Nelson (2005)](https://arxiv.org/pdf/astro-ph/0507180#page=6) · [Ensemble CSV](table2.csv)

The target is the state of the solids immediately **before** giant insertion. Lab uses the [zone masses and counts](research.md#unevolved-solids) from Table 1. The zone counts give 4,728 super-planetesimals despite a printed total of 4,278. Each realization starts with 24.81 M⊕ and 75 protoplanets orbiting 1 M☉. Ages count forward from this draw, with no offset for the nominal age of the nebula. No published outcome enters either evolution kernel.

## What Table 2 tests

Each cell below gives **paper / statistical mean**. The statistical calculation uses eight independent initial seeds (2005–2012) and 250 yr updates. Each seed follows one disk through all five ages. The published scenarios use five disk instances. The original phases are unavailable. The mean estimates describe a different model with fixed protoplanet orbits. The direct integrator has no measured result at a Table 2 age.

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

The split step applies a half drag update, a half gravitational perturbation kick, a Kepler drift about the star, a half kick at the new positions and a half drag update. Each drag substep solves the frozen-position quadratic law analytically. Universal variables handle the Kepler drift. The shared adaptive cap is at most eight days (365.25 days per model year). The solver limits the step to 0.2 of the pair crossing and dynamical times, tightening to 0.035 inside the Hill sphere for separations below 0.1 AU. An additional cap applies near the host and at high speeds. Reducing the day cap also tightens the encounter limits in proportion to its square root. This variable-step splitting differs from Mercury 6. It has no claim of long-term symplectic accuracy.

At potential contact Lab checks radial turning points and bisects partial steps to locate the first inward crossing. Very shallow grazes and multiple extrema within a step can be missed. Collisions conserve mass and linear momentum and combine material volumes. The remnant retains the first protoplanet ID. No fragmentation, spin tracking or mutual packet collisions occur. The host absorbs material at 0.1 AU and the remaining coordinates shift with the host. There is no outer removal criterion. The mass budget counts all surviving bodies, including any unbound ones. The plot shows bound orbits. Gas drag and mergers both change mechanical energy.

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

For seed 2005 the full direct population remains at 4,803 bodies through 200 yr with an eight-day cap and annual outputs (88,992 steps). The protoplanet RMS eccentricity changes from 0.01003 to 0.00805. The packet RMS changes from 0.00988 to 0.01001. A separate four-day run reaches 100 yr in 60,566 steps. Neither records an impact. The controlled collision fixtures therefore supply the merger tests. Even 200 yr covers only 0.2% of the first Table 2 age. Short checks cannot establish the accuracy of an ensemble at 3 Myr.

## Statistical calculation

The [separate rate model](../src/growth.rs) applies [Thommes, Duncan & Levison (2003), equations 7–9](https://arxiv.org/pdf/astro-ph/0303269#page=5) and [equation 25](https://arxiv.org/pdf/astro-ph/0303269#page=9) to the same initial masses and axes. No orbital phases evolve. There are no embryo mergers, scattering, resonances or changes to the central potential. This is a reduced comparison and has no independent IAS15 validation.

- The feeding zone has width eight Hill radii centred on each fixed protoplanet. For each packet, the closest eligible of the two radially adjacent protoplanets supplies the rate. In that annulus, setting the stirring and damping times equal gives e⁵ = 40 a² Ω (M/M★)² T_gas / area. Here T_gas is the inverse of the midplane quadratic drag coefficient times Keplerian speed. Outside a zone, eccentricity damps without stirring.
- Equation 25 gives radial drift with i = e/2, α = 11/4 and the fractional headwind from the gas profile. The step advances a^(9/4), which is linear in time for cold circular particles in the small-headwind limit. The inner sink takes precedence when drift crosses 0.1 AU in the same interval as a capture.
- Dividing the equation 7 accretion rate by the packet mass in a uniform annulus gives the per-packet hazard 6π √(G/M★) M R_core / (area √a e²). Each packet draws one exponential threshold from PCG32, stream 54, with the initial seed XOR 0xa8ce77ed. Crossing this threshold transfers the full packet mass and its ice component. Rates are frozen over each interval. Event times refer to interval ends.
- The fixed feeding centres, annulus width, discrete sampling and lack of scattering are modelling choices. This calculation cannot initialize a giant passage from Cartesian orbits. A test of the published outcomes requires independent directly evolved disks, convergence checks, phase ensembles and a subsequent migration calculation.
