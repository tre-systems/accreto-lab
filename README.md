# Accreto Lab

[Open Accreto Lab](https://accreto-lab.tre.systems) · [Disk evolution](https://accreto-lab.tre.systems/evolution.html) · [Disk analysis](https://accreto-lab.tre.systems/analysis) · [Research review](docs/research.md) · [Validation](#validation)

Accreto Lab runs reproducible experiments in planetary dynamics. A researcher can change a system, integrate it twice, inspect the differences and export the results entirely in a browser. The application keeps files and calculations on the device. It needs no account or installation.

**Scientific scope.** The orbital workspace models Newtonian gravity with an optional Type II force and stops at first contact. The separate disk workspace models pre-migration solids with gas drag, inelastic accretion and stellar removal. Neither establishes long-term stability or habitability.

## Compare the pre-migration disk with Fogg & Nelson

[Disk evolution](https://accreto-lab.tre.systems/evolution.html) starts with a statistical calculation at the five [Table 2](https://arxiv.org/pdf/astro-ph/0507180#page=6) epochs. Use **Show Lab − paper** to inspect signed residuals. This approximation fixes the protoplanet orbits and estimates packet capture. It overpredicts the surviving solid mass at 3 Myr by about 9.2 Earth masses across eight seeds. See the [methods and numerical checks](docs/disk.md) and [all 80 results](docs/table2.csv).

Select **Direct N-body** to integrate the 4,803 solids with mutual forces, excluding interactions between super-planetesimals. Start with one year. Save a **Checkpoint** after pausing or reaching the target. The end epoch is absolute and **Continue integration** resumes the same disk. The first Table 2 epoch is 100,000 orbital years. Browser calculations stop when the page closes. The app leaves unreached epochs blank. [Inspect the saved Scenario I disk](https://accreto-lab.tre.systems/evolution?scenario=I) to examine the native calculation and its transfer ledger.

At 100,000 yr the [direct comparison](docs/disk.md#scenario-i-at-100000-years) gives 56 protoplanets, 3,851 packets and a protoplanet fraction of 0.19871. The largest body reaches 0.40 M⊕ against 0.22 M⊕ in the paper. No material reaches the stellar sink in this realization. The measured disk retains 24.81 M⊕ against 24.4 M⊕ in Table 2.

[Disk analysis](https://accreto-lab.tre.systems/analysis) compares ten independently drawn disks and eight matched refinements at 100,000 yr. All 18 runs retain 24.81 M⊕. At eight days the largest protoplanet ranges from 0.180 to 0.465 M⊕. Inspect a run to trace merger trees, radial transport, orbital excitation and the mass, energy and angular momentum budgets. [Drift checks](https://accreto-lab.tre.systems/analysis?view=drift) compare a single packet with circular torque predictions and REBOUND IAS15. See the [study design, interpretation and reproduction commands](docs/ensemble.md).

**Hybrid** evaluates every required pair in double precision and takes smaller steps within encounter groups. **Shared** uses one adaptive step across the disk. **Auto** measures the cost of screening encounters, including WebGPU readback, on longer calculations. WebGPU handles integer bounding boxes only. Rust resolves encounters and integrates trajectories in f64. The [direct checks](docs/disk.md#direct-checks) include REBOUND, step refinement, conservation and browser comparisons. The [native runner](docs/disk.md#native-runs) uses the same Rust equations, parallel force evaluation and automatic restarts from disk.

## Run a comparison

1. Open **Warm Jupiter**. The example places a 159 Earth-mass giant at 0.46 AU with two exterior planets. The system is synthetic. The first calculation covers 24 orbital years.
2. Select a body on the map or in **Diagnostics**. Switch between eccentricity, semi-major axis and inclination. Click a plot to inspect the nearest saved sample.
3. Leave **Compare at half timestep** selected. Run at 256 and then 512 steps per shortest initial orbit. Check the peak separation of matched trajectories as well as the energy and angular momentum errors. Small conservation errors alone do not bound phase error.
4. Use **Edit bodies** to change one orbital element while keeping the others fixed. The table on the left gives the initial elements. The map and readouts follow the playback cursor. Changing playback speed cannot change any calculated value.
5. Export the experiment JSON and the time series CSV together. Use **Checkpoint** to start a new integration from a specific sample.

**Kepler control** tests an isolated two-body orbit. **Near 3:2** sets a period ratio close to commensurability. Resonant capture requires additional evidence, such as libration of a resonant angle.

### Inspect an encounter

Select **Close flyby**, then **Inspect approach**. The map centres on body A, plots B’s saved XY offsets and draws both radii to scale. Read the 3D separation beneath the plot. Projected discs can overlap even when the bodies miss. Use **First contact** to compare the outcome for a slightly different initial semi-major axis. A contact ends the calculation. Save the series to retain the terminal velocities.

**Accuracy & stopping** sets a local tolerance and a minimum centre separation for every pair. A 0.001 AU limit stops the flyby before the minimum. Set it to zero to use the physical radii alone. Compare the stopping pairs, times and distances across resolutions before interpreting a close pass.

### Test the Fogg–Nelson force

Select **Type II · isolated giant** to integrate 20,000 yr from 5 AU. Untick the Type II force and rerun to measure drift under gravity alone. Enable the force and choose **Run to 0.1 AU** for the full isolated passage. **Giant and embryo** tests the same force with an inclined giant and one perturber. **Initial disk · Table 1** generates a separate seeded sample for inspection and CSV export. The [research notes](docs/research.md#foggnelson-2005-controls) specify the force, disk sampling and limits of the comparison with the paper.

## Orbital workspace model and clocks

- The units are AU, solar masses and years with G = 4π². A year is the Kepler period for a massless body at 1 AU around one solar mass. Synthetic inputs use 1 M⊕ = 3.0034896 × 10⁻⁶ M☉.
- Initial elements are astrocentric. Lab rotates the orbital-plane vectors through the argument of periapsis, inclination and longitude of the ascending node. The phase is **true anomaly**, in degrees. The integration frame is inertial and initially barycentric. The system view shows osculating two-body orbits projected onto XY with enlarged markers.
- [Rust](src/lib.rs) sums every gravitational pair in f64 without softening. For duration T, resolution R and shortest initial period P, the nominal number of steps is N = ceil(TR/P), with h = T/N. The browser accepts 1–64 initially bound planets. N times the number of pairs is limited to 200 million for fixed steps and 10 million for adaptive steps.
- **Fixed** uses a fourth-order [Yoshida composition](https://doi.org/10.1016/0375-9601%2890%2990092-3) of three kick–drift–kick steps with coefficients w, 1 − 2w and w, where w = 1 / (2 − 2^(1/3)). It ignores radii and rejects a step if 4|h| reaches either the pair crossing time r/|Δv| or √(r³/G(m₁+m₂)) in a force evaluation. This heuristic can miss encounters.
- **[Adaptive](src/adaptive.rs)** uses whole-system Bulirsch–Stoer extrapolation. It caps the step at h and 0.15 times the shortest of those pair timescales. The modified midpoint sequence uses 2, 4, …, 16 substeps with endpoint averaging and extrapolation in 1/n². From n = 8, successive diagonal estimates for each position and velocity vector q must differ by at most ε(10⁻³ + ‖q‖) in model units. Failure halves the trial interval. Compensated summation carries time-rounding errors to the next step and accounts for them at each output boundary. Each worker allows five million accepted steps. This local estimate gives no global error bound. The method is non-symplectic.
- The adaptive solver checks all pairs including the host at each accepted step. A negative to nonnegative change in r·Δv brackets a minimum. Lab bisects and reintegrates from the left endpoint to locate the minimum and any earlier inward crossing of max(Rᵢ + Rⱼ, stop distance). Bisection stops at a bracket width of 10⁻¹⁴ yr, clock precision or 48 iterations. The earliest stop wins. The reported minimum includes endpoints and excludes all later motion. Multiple extrema in one step and near tangencies can escape detection. The orbital workspace has no regularisation, merger or escape prescription.
- Independent workers compare h and h/2. For adaptive runs these are caps and the second worker also divides ε by ten. Lab compares host-relative planet positions only at identical sample times. The **Numerical checks** panel also compares each run at its own stop or closest approach. The JSON field `summary.eventDifference` holds absolute differences in time, separation and relative speed when the event type and pair agree. It cannot identify whether two minima belong to the same orbital passage.
- The regular grid includes at most 1,801 samples. Short adaptive runs retain additional internal steps. Lab includes the closest and stopping states, which can differ in time between runs. Sparse playback can alias motion even when integration resolves it.
- Peak energy and angular momentum residuals are maxima over saved base samples of |E − E₀ − W|/|E₀| and ‖L − L₀ − J‖/‖L₀‖. The plotted energy residual retains its sign. External work W and angular impulse J vanish for gravity alone.

### Accreto cutoffs

Import one cutoff or choose a record from the [Accreto stability archive](https://accreto.tre.systems/data/stability-states.json). Lab rotates (x, y, z) to (x, −z, y) for positions and velocities, uses the supplied mass conversion, keeps particles ≥ 0.12 M⊕ and recentres the retained system. Omitted masses cease to exert gravity. The adaptive solver uses supplied radii in AU, defaulting to zero where absent. The cutoff model excludes residual gas, drag, atmospheric evolution and growth.

The [bundled cutoff](web/cutoff.json) is the first record's cutoff from Accreto's [stability data](https://github.com/tre-systems/accreto/blob/main/static/data/stability-states.json), under the [supplied MIT notice](web/cutoff-LICENSE.txt). At seed 183000265 the accelerated formation clock reads 4.5917 Myr while the model has integrated 64.532 orbital years. Lab retains 15 planets and excludes 125 smaller bodies. **Lab time starts at zero at this cutoff.** Integrating two more years cannot reconstruct the missing orbital history. See [Accreto's independent tests](https://accreto.tre.systems/stability).

### WebGPU field

The [compute shader](web/field.wgsl) evaluates a grid of massless probes in the host's XY plane. At position x, with host-relative planetary positions rᵢ, the dimensionless field is

    |x|² × ‖ Σᵢ (mᵢ / M★) [ (rᵢ − x) / |rᵢ − x|³ − rᵢ / |rᵢ|³ ] ‖.

The second term accounts for the acceleration of the host. Colours span 10⁻⁶ to 10⁻¹ with half-decade contours. The scale clips the display only. The field is instantaneous. It does not integrate a test particle.

[WGSL's concrete floating-point types](https://www.w3.org/TR/WGSL/#floating-point-types) motivate a separate precision policy. WebGPU computes the grid in f32. For each result the app compares a 5 × 5 lattice with Rust f64, requiring absolute difference ≤ 10⁻¹⁰ + 10⁻³ × reference. Failure or lack of WebGPU selects the CPU. Cancellation, singularities and unsampled cells can still give inaccurate field values. Only the f64 solver advances the bodies.

## Files and reproducibility

Lab JSON uses the schema `accreto-lab/v1`. Each row in `state.rows` is [mass, x, y, z, vx, vy, vz] in the integration frame. The host is first. `state.radii` gives one radius in AU per body. The file includes names, source metadata, revision, step settings and the parent run summary. The initial Cartesian rows are authoritative on import.

A checkpoint replaces these rows with the base solution at the cursor and records the Lab epoch. Reopening it starts a new run with a fresh conservation baseline and a step computed from the new initial periods. For exact replay of the original step sequence, reopen the original experiment with the same build. Floating point differences can accumulate across platforms.

The series CSV contains both resolutions, inertial vectors, astrocentric elements, force settings, energy, angular momentum and external contributions. For adaptive output, `dt_yr` stays blank, `step` identifies the enclosing accepted step and `step_cap_yr` gives the maximum requested step. Join runs by `run_yr` for common samples. Use `closest` and `stop` to find the events in each series. The grid CSV gives pixel-centre coordinates, epoch, field ratio and backend. Save the checkpoint at that epoch alongside the grid.

## Validation

[Disk validation](docs/disk.md#direct-checks) covers the full initial population, drag, collisions and stellar removal. The results below refer to the orbital workspace.

[The reference test](tests/reference.py) sends identical initial Cartesian states to the release WebAssembly and REBOUND 4.6.0 IAS15 with ε = 10⁻¹¹. It compares every hundredth saved frame and the endpoint. At 256 requested steps per shortest period, the maximum sampled planet–host position errors against IAS15 are approximately

| System | Interval | h error, AU | h/2 error, AU | Ratio |
| --- | ---: | ---: | ---: | ---: |
| Warm Jupiter | 24 yr | 8.365 × 10⁻⁵ | 5.228 × 10⁻⁶ | 16.00 |
| Accreto 183000265 | 2 yr | 8.514 × 10⁻⁶ | 5.321 × 10⁻⁷ | 16.00 |

CI requires the finer error below 8 × 10⁻⁶ AU and a ratio between 14 and 18 on each fixture. The results constrain these short, smooth trajectories only. The browser's h versus h/2 figure uses more samples and a different comparator. IAS15 runs in the test suite.

### Adaptive encounters

[Seven cases](tests/encounters.py) test the release WebAssembly against [REBOUND IAS15](https://rebound.hanno-rein.de/integrators/ias15/) at ε = 10⁻¹¹. IAS15 brackets events from its own steps and refines the event time independently. The cases cover a flyby, first contact, inclined and retrograde passes, a stellar periapsis at e = 0.98 and two thresholds bracketing a grazing encounter. Both resolutions agree with IAS15 on all seven outcomes. The following are maximum absolute differences for these fixtures, with 128 requested steps per shortest orbit and its refinement.

| Quantity | Measured maximum | CI limit |
| --- | ---: | ---: |
| Event time (yr) | 3.22 × 10⁻¹³ | 10⁻¹⁰ |
| Event separation (AU) | 4.30 × 10⁻¹⁵ | 10⁻¹⁰ |
| Relative speed (AU/yr) | 4.06 × 10⁻¹¹ | 10⁻⁶ |
| Inertial position at saved times (AU) | 4.26 × 10⁻¹¹ | 10⁻⁸ |
| Inertial velocity at saved times (AU/yr) | 3.10 × 10⁻¹⁰ | 10⁻⁶ |

These differences measure agreement for selected initial conditions. They cannot establish accuracy for arbitrary scattering geometries or after chaotic divergence.

### Migration controls

[The 1,000 yr IAS15 comparisons](tests/migration.py) implement the velocity-dependent force separately in Python. The largest sampled position differences are 1.29 × 10⁻¹⁰ AU for the isolated giant and 2.50 × 10⁻¹⁰ AU for the tilted giant and embryo. CI checks positions to 10⁻⁷ AU, the giant’s semi-major axis to 10⁻⁹ AU and normalized external work and torque integrals to 10⁻⁹.

[The full isolated passage](tests/adaptive.test.mjs) checks the circular orbit-averaged prediction a(t) = 5(1 − 1.5t/237000)^(2/3) AU. Both runs reach 0.1 AU at about 157,553.109 yr. CI requires the time within 0.001 yr, sampled semi-major axes within 10⁻⁷ AU and energy and angular momentum residuals below 10⁻⁷ and 10⁻⁸ respectively. The maximum position difference between the two runs at common output times is approximately 9.93 × 10⁻⁵ AU. This check tests secular evolution only. It cannot validate orbital phase, capture or the fate of disk material.

## Development

Use stable Rust with rustfmt, Clippy and the wasm32-unknown-unknown target, wasm-pack 0.15.0, Node 24.2+ and uv. The web client has no npm runtime dependencies.

```sh
rustup target add wasm32-unknown-unknown
npm run build
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
npm test
npm run serve
```

Open [localhost](http://127.0.0.1:8789/). In another terminal, run `uv run tests/firefox.py --gpu` with a WebGPU-capable Firefox. The test compares exported grid cells with an independent Python sum and checks editing, playback, encounter stops, disk generation, downloads, restarts and layout. Use `--headless` to allow CPU fallback and add `--long` to exercise the full isolated migration in Firefox.

Cloudflare Workers serves the static `dist/` directory on the custom domain in [wrangler.jsonc](wrangler.jsonc). A clean build embeds the current Git revision. After an authorised deployment, run `uv run tests/firefox.py https://accreto-lab.tre.systems/ --gpu`.
