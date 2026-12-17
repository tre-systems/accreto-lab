# Fogg–Nelson Scenario I

[Disk analysis](https://accreto-lab.tre.systems/analysis) · [Run data](../web/ensemble/runs.csv) · [Initial conditions and direct solver](disk.md#direct-integration) · [Table 2](https://arxiv.org/pdf/astro-ph/0507180#page=6)

The experiment integrates the solids for 100,000 physical years **before** a giant is introduced. The question is whether the specified disk, gas drag, scattering and mergers reproduce the mass loss and growth reported for Scenario I. The reference values are read only at analysis time. No parameters are fitted to the outcome.

## Study design

The experimental unit is an initial disk. Seeds 2005–2014 give ten independent draws from the [Table 1 generator](research.md#unevolved-solids), each with 75 protoplanets and 4,728 packets. A packet represents a swarm of planetesimals. The two zone counts sum to 4,728, while the table and text give a total of 4,278. The zone counts and individual masses give 24.81 M⊕. The paper rounds its initial mass to 24.8 M⊕. Comparing that with the rounded 24.4 M⊕ in Scenario I implies about 0.4 M⊕ lost. The paper does not give the exact mass transferred or the starting Cartesian orbits.

Each draw uses the 8-day outer cap in [§2.3](https://arxiv.org/pdf/astro-ph/0507180#page=6). The first five draws also use 4 days and the first three also use 2 days. These are paired refinements. Each pair shares its initial coordinates exactly. The three groups are analysed separately. A change in cap also tightens the local timestep limits. The native Rust hybrid solver evaluates all forces in double precision and uses CPU encounter searches. Simulation time and step count do not depend on playback speed.

## Scenario I comparison

**None of the 18 integrations transfers mass to the star.** The experiment covers 1.8 million integrated disk years in 146,522,321 accepted steps plus local substeps. All runs retain 24.81 M⊕. The maximum absolute mass residual at 100,000 yr is below 1.23 × 10⁻¹² M⊕. The discrepancy with the published mass persists across all ten starting disks and all three step caps.

| Quantity | Table 2 | 8 d mean | Sample SD | 8 d range | Mean − paper |
| --- | ---: | ---: | ---: | ---: | ---: |
| Solids (M⊕) | 24.4 | 24.81 | 0 | 24.81–24.81 | +0.41 |
| Largest protoplanet (M⊕) | 0.22 | 0.3015 | 0.0862 | 0.180–0.465 | +0.0815 |
| Protoplanets | 56 | 55.8 | 1.99 | 54–59 | −0.2 |
| Super-planetesimals | 3,863 | 3,916 | 103.27 | 3,765–4,118 | +53 |
| Protoplanet mass fraction | 0.20 | 0.19440 | 0.01044 | 0.17301–0.20738 | −0.00560 |

The published counts, largest mass and protoplanet fraction fall inside the observed 8-day ranges. The retained mass falls outside. The quoted zero SD refers to physical mass after accounting for floating-point summation. Ten independent disks with zero stellar captures give a one-sided 95% upper limit of 1 − 0.05^(1/10) ≈ 0.259 on the probability of **any** capture under this model, assuming a common probability and independent draws. Repeated integrations of a seed do not increase that sample size.

| Matched statistic | 4 d − 8 d mean (5 pairs) | Mean absolute change | 2 d − 4 d mean (3 pairs) | Mean absolute change |
| --- | ---: | ---: | ---: | ---: |
| Solids (M⊕) | 0 | 0 | 0 | 0 |
| Largest protoplanet (M⊕) | +0.0080 | 0.1090 | −0.0925 | 0.1075 |
| Protoplanets | 0 | 2.8 | +2 | 2 |
| Super-planetesimals | −11.4 | 125.4 | +52 | 52 |
| Protoplanet mass fraction | +0.003144 | 0.012092 | −0.005341 | 0.005341 |

Signed averages can hide changes of opposite sign. For example the largest body changes by −0.1525 M⊕ in seed 2005 and +0.1725 M⊕ in seed 2006 when the cap halves from eight to four days. The mean absolute changes are large relative to the published mass of 0.22 M⊕. Neither the individual growth histories nor the largest-body distribution has demonstrated convergence.

### How far does material drift?

The closest sampled body is [packet 2726 in seed 2013 at eight days](https://accreto-lab.tre.systems/analysis?view=drift&measure=inner). At 100,000 yr, 0.185 M⊕ of solids lies inside 0.2 AU in cylindrical radius in this disk. The minimum sampled distance is 0.168005 AU and the minimum sampled osculating pericentre is 0.167690 AU. The [trajectory comparison](../web/inner-orbit.csv) follows this packet back to a = 0.407824 AU, e = 0.006335. It replays the same coordinates with the other solids removed.

| Model | Final semimajor axis (AU) |
| --- | ---: |
| Full disk, Lab | 0.167876406 |
| Isolated packet, Lab | 0.322809918 |
| Isolated packet, IAS15 | 0.322809906 |
| Circular torque approximation | 0.324374635 |

The interaction with the disk increases the net inward transport in this example. The control removes all other solids, so it cannot separate direct gravitational kicks, eccentricity excitation and changes in drag. The packet is selected after inspecting the endpoints. Its history illustrates a possible outcome and does not estimate the typical drift.

The stellar detector can miss an excursion if it only tests the two endpoints of an outer step. The energy and angular momentum guard below resolves the constructed cases. The eight-day runs of seed 2005 with and without the guard give identical results for all 896 transfers, terminal coordinates and the clock correction. That defect cannot explain this seed's mass discrepancy. The published realization, exact implementation choices and sensitivity of rare close passages remain open sources of uncertainty.

## Stellar accretion and drift

[Inspect the controls](https://accreto-lab.tre.systems/analysis?view=drift) · [Numerical measurements](../web/drift.json) · [Reference driver](../tests/drift.py) · [Independent force](../tests/drag.c)

The gas law follows [equations 3–4](https://arxiv.org/pdf/astro-ph/0507180#page=3) and [8–9](https://arxiv.org/pdf/astro-ph/0507180#page=4). At 1 AU the midplane density is 3 × 2 × 10⁻⁹ × (160/240) × (7/10) = 2.8 × 10⁻⁹ g cm⁻³. The drag coefficient is 1. The physical radius is 10 km. A packet exerts gravity with its full swarm mass. Its drag acceleration depends on the density of its constituent planetesimals, 3 g cm⁻³ for rocky material and 2 for icy material. The independent REBOUND calculation converts velocity to cm/s, evaluates the force from the cross section and physical mass and converts the acceleration back to AU/yr².

For a circular, coplanar orbit with semimajor axis a in AU, let v be the circular relative speed of star and packet and v_g the gas speed. The packet's small contribution to the relative gravitational parameter enters v. The gas speed uses the host alone. Equating the specific headwind torque to the time derivative of √(μa) gives

    K = 3 C_D ρ_g AU_cm / (8 ρ_s r_pl,cm)
    v = √(G (M_star + m_packet) / a)
    v_g = √((1 − 0.0038 √a) G M_star / a)
    da/dt = −2 a K (v − v_g)² / v

The code integrates the inverse drift speed from the destination to the launch radius by composite Simpson quadrature, then inverts the travel time by bisection. This approximation assumes slow circular drift. It excludes stirring by other bodies, eccentricity and inclination damping. REBOUND 4.6.0 IAS15 with ε = 10⁻¹⁰ provides the trajectory comparison at 1, 100, 1,000, 10,000, 25,000, 50,000, 75,000 and 100,000 yr. The five starts include three circular controls, a rocky packet with (e, i) = (0.01, 0.005 rad) at 0.4 AU and an icy test packet with (0.08, 0.045 rad) at 1 AU. The latter is a force test outside its birth zone.

| Circular start (AU) | Origin | Predicted a at 100 kyr (AU) | IAS15 (AU) | Predicted arrival at 0.1 AU (yr) |
| ---: | --- | ---: | ---: | ---: |
| 0.4 | Rocky | 0.313872875696 | 0.313872875699 | 227,338 |
| 1 | Rocky | 0.975838245461 | 0.975838245462 | 1,857,707 |
| 3 | Icy | 2.990928958817 | 2.990928958817 | 14,728,381 |

Across 72 circular comparisons the maximum absolute Lab–IAS15 semimajor axis difference is 2.39 × 10⁻⁸ AU, rounded up. It is below 2.77 × 10⁻⁷ of the reference drift. Across 48 eccentric comparisons the maximum is below 7.75 × 10⁻⁸ AU. These tests constrain the implemented force and radial drift. They cannot establish agreement on a chaotic many-body trajectory.

### Detecting a crossing

The star absorbs material at a three-dimensional distance of 0.1 AU. An eccentric body can enter and leave the sphere within a single outer step. The substep test uses the radial speed implied by angular momentum and orbital energy at 0.12 AU. A positive squared radial speed there selects shorter steps. Only contact with the 0.1 AU surface transfers mass. The [regression cases](../tests/hybrid.test.mjs) start at 0.265 AU with pericentres 0.080, 0.099 and 0.1001 AU. Both solvers detect first contact for the two crossing cases and leave the near miss intact at all three semimajor axes.

| Cap | Lab arrival from 0.10001 AU (yr) | Absolute difference from IAS15 (yr) | Lab arrival from 0.4 AU (yr) |
| ---: | ---: | ---: | ---: |
| 8 d | 2.36247950 | 4.10 × 10⁻⁴ | 227337.56250 |
| 4 d | 2.36207435 | 4.68 × 10⁻⁶ | 227337.52167 |
| 2 d | 2.36207165 | 1.98 × 10⁻⁶ | 227337.51147 |

IAS15 locates the near-boundary crossing at 2.36206967 yr. The long control uses the circular torque prediction of 227337.50796 yr. Even a body starting at the disk's inner edge requires more than twice the Scenario I interval to arrive by circular drag alone. Early delivery would require a faster route, for example scattering or eccentricity excitation. The controls do not identify how the published disk lost its mass.

## REBOUND restart checks

[All 90 comparisons](ensemble-checks.csv) · [Relative orbit of the tight pair](pair.csv) · [Validation driver](../tests/solids.py)

Each of the 18 saved disks supplies its own starting Cartesian coordinates to a fresh eight-day integration. Lab uses the release WebAssembly hybrid solver. REBOUND 4.6.0 uses IAS15 with ε = 10⁻¹¹, a separate Python implementation of gas drag, active star and protoplanets, and massive type 1 test particles with backreaction. The time coordinate restarts at zero because the gas is static. The test compares host-relative positions and velocities at the end of the same eight physical days. No collisions occur over these intervals.

| Restart cap | Maximum position difference (AU) | Maximum velocity difference (AU/yr) |
| ---: | ---: | ---: |
| 8 d | 6.72 × 10⁻⁶ | 0.0132 |
| 4 d | 1.64 × 10⁻⁶ | 0.00660 |
| 2 d | 4.34 × 10⁻⁷ | 0.00330 |
| 1 d | 2.74 × 10⁻⁷ | 0.00165 |
| 0.5 d | 8.61 × 10⁻⁸ | 0.000825 |

The table takes the maximum Euclidean difference over all bodies and all disks, separately for each quantity. Both maxima decrease at every refinement within each disk. These are short tests of the force model and stepping on evolved systems. They cannot bound accumulated error over the preceding 100,000 years.

### Tight pair in seed 2012

The largest velocity differences occur in the [eight-day disk of seed 2012](https://accreto-lab.tre.systems/analysis?view=growth&run=2012-8). Protoplanets 24 and 34 have masses 0.0900 and 0.0375 M⊕. At the final epoch their separation is 4.8564 × 10⁻⁵ AU, about 1.19 times the sum of their model radii. The instantaneous two-body period is about 4.79 hours. The solver takes local substeps within the outer step. Over about 40 mutual revolutions the norm of the error in the relative position vector divided by the IAS15 separation is 3.35% at an eight-day outer cap, 0.209% at half a day and 0.0518% at three hours. A small absolute position difference in AU can conceal a substantial error in the mutual orbit.

For this pair the cap reduction also reduces the local timestep by its square root. The observed relative error halves approximately with each halving of the outer cap. The model excludes tides and material deformation and merges solid spheres at contact. The long-term survival and phase of a pair this close require dedicated convergence tests and additional contact physics.

## Reading the analysis

- **Ensemble** compares one point per run with the printed Table 2 values. Deltas use Lab minus paper. Seed spread uses sample SD and interpolated quartiles at fractional rank (n − 1)p, indexed from zero. For ten independent draws the second and ninth sorted values bracket the population median with coverage at least 1 − 2(1 + 10)/2¹⁰ = 97.8515625% by the binomial sign test. This interval concerns the model under its draw distribution. It excludes systematic uncertainty in the physics and the paper. With only three or five draws the range cannot provide a distribution-free 95% interval. Paired changes use finer minus coarser within each seed.
- **Growth & ancestry** replays each transfer by ID, including earlier captures by donors. The star has ID zero. Its displayed mass is the gain from the disk. Rocky and icy labels refer to the starting side of the 2.7 AU snowline. They do not measure water content. The CSV includes transfer time, direct parent, starting mass, transferred mass, icy contribution, separation and relative speed.
- **Disk profiles** uses cylindrical radius for surface density, dividing each bin's mass by π(R²_outer − R²_inner). Eccentricity and inclination histograms count bodies within each class. Overflow is included in the denominators and CSV. Profiles are instantaneous. The smallest host distance and the smallest osculating pericentre can belong to different objects. Neither is a continuous minimum.
- **Budgets** uses M⊕, AU and years. Barycentric energy includes stellar and all modelled pair potentials. Angular momentum is the orbital vector about the system barycentre. There is no packet–packet potential, internal binding energy or spin. The solver sums the before/after jumps at mergers and stellar captures. The remaining change includes integration error and, with gas enabled, physical dissipation. Mass residual is remaining solids plus stellar gain minus 24.81 M⊕.

The simulator records browser profiles at existing step boundaries, with up to roughly 80 intervals per segment. A checkpoint without profiles provides only its current orbital state. Transfer history remains available. Continuation starts a new sampling segment. The CSV and SVG controls export the underlying data and a standalone vector figure. Checkpoint JSON contains the exact start when available and the terminal state for continuation. Intermediate binned profiles cannot restart an orbit.

## Reproduction

Run these commands from the repository root with Rust, wasm-pack, Node, a C compiler and uv. The long controls check the production hybrid solver before starting the full study. Each of the eight worker slots runs one independent native integration on one CPU thread. Adjust the job count to the host.

```sh
npm run build
uv run tests/drift.py --long --out target/drift.json
uv run scripts/ensemble.py target/experiment --jobs 8
node scripts/pack-study.mjs target/experiment target/packed
uv run tests/solids.py --ensemble target/packed > target/ensemble-checks.csv
uv run tests/solids.py --checkpoint target/packed/2012-8.json.gz --pair 24 34 > target/pair.csv
uv run tests/drift.py --follow target/experiment/2013-8 --out target/inner-orbit.csv
```

The experiment writes a restart every 100 yr and a Cartesian snapshot every 1,000 yr. Repeat the same command to resume interrupted work. The manifest locks the solver sources, compiler and schedule. The packer reconciles every census against the transfer ledger, checks the sampled states and writes compressed checkpoints with SHA-256 checksums. The [study index](../web/ensemble/index.json) contains the compiler, source hashes, step counts and checkpoint checksums. Force evaluation order is deterministic on the test machine. Different compilers, math libraries and output schedules can change encounter histories. The published files provide the measured outcomes for comparison.
