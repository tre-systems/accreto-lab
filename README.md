# Accreto Lab

[Open Accreto Lab](https://accreto-lab.tre.systems) · [Research review](docs/research.md) · [Validation](#validation)

Accreto Lab runs short, reproducible experiments in planetary dynamics. A researcher can change a system, integrate it twice, inspect the differences and export the results entirely in a browser. The application keeps files and calculations on the device. It needs no account or installation.

**Scientific scope.** Lab models isolated Newtonian point masses. It can test whether a particular trajectory is resolved over a specified interval. It cannot certify long-term stability, infer habitability or simulate formation, migration or collisions.

## Run a comparison

1. Open **Warm Jupiter**. The example places a 159 Earth-mass giant at 0.46 AU with two exterior planets. The system is synthetic. The first calculation covers 24 orbital years.
2. Select a body on the map or in **Diagnostics**. Switch between eccentricity, semi-major axis and inclination. Click a plot to inspect the nearest saved sample.
3. Leave **Compare at half timestep** selected. Run at 256 and then 512 steps per shortest initial orbit. Check the peak separation of matched trajectories as well as the energy and angular momentum errors. Small conservation errors alone do not bound phase error.
4. Use **Edit bodies** to change one orbital element while keeping the others fixed. The table on the left gives the initial elements. The map and readouts follow the playback cursor. Changing playback speed cannot change any calculated value.
5. Export the experiment JSON and the time series CSV together. Use **Checkpoint** to start a new integration from a specific sample.

**Kepler control** tests an isolated two-body orbit. **Near 3:2** sets a period ratio close to commensurability. Resonant capture requires additional evidence, such as libration of a resonant angle.

## Model and clocks

- The units are AU, solar masses and years with G = 4π². A year is the Kepler period for a massless body at 1 AU around one solar mass. Synthetic inputs use 1 M⊕ = 3.0034896 × 10⁻⁶ M☉.
- Initial elements are astrocentric. Lab rotates the orbital-plane vectors through the argument of periapsis, inclination and longitude of the ascending node. The phase is **true anomaly**, in degrees. The star and planets move about the barycentre. Plotted ellipses are osculating two-body orbits projected onto XY. Body symbols exaggerate radii.
- [Rust](src/lib.rs) sums every pair without softening. A fourth-order [Yoshida composition](https://doi.org/10.1016/0375-9601%2890%2990092-3) uses three kick–drift–kick steps with coefficients w, 1 − 2w and w, where w = 1 / (2 − 2^(1/3)). Independent workers run the same f64 WebAssembly module at h and h/2.
- For duration T, requested resolution R and shortest initial period P, the step count is ceil(TR/P) and h = T / count. At most 1,801 samples include both endpoints. The final output interval can be shorter than the others. Plots use actual sample times. Long runs can alias orbital motion even when the integration resolves it.
- A pair triggers a stop if 4|h| reaches either its separation divided by relative speed or √(r³/G(m₁+m₂)) in a force evaluation. This heuristic can miss encounters. The solver has no physical radii, adaptive stepping, merger rule or escape classification. Choose an encounter solver for scattering. The browser accepts 1–64 initially bound planets and caps base steps times unique pairs at 200 million.
- The peak energy and angular momentum errors are maxima over saved base samples, using |E − E₀|/|E₀| and ‖L − L₀‖/‖L₀‖. The plotted energy difference retains its sign. The resolution comparison takes the maximum Euclidean separation across planets and common sample times in the host frame.

### Accreto cutoffs

Import one cutoff or choose a record from the [Accreto stability archive](https://accreto.tre.systems/data/stability-states.json). Lab rotates (x, y, z) to (x, −z, y) for positions and velocities, uses the supplied mass conversion, keeps particles ≥ 0.12 M⊕ and recentres the retained system. Omitted masses cease to exert gravity. Lab ignores radii, residual gas, drag, atmospheric evolution and growth.

The [bundled cutoff](web/cutoff.json) is the first record's cutoff from Accreto's [stability data](https://github.com/tre-systems/accreto/blob/main/static/data/stability-states.json), under the [supplied MIT notice](web/cutoff-LICENSE.txt). At seed 183000265 the accelerated formation clock reads 4.5917 Myr while the model has integrated 64.532 orbital years. Lab retains 15 planets and excludes 125 smaller bodies. **Lab time starts at zero at this cutoff.** Integrating two more years cannot reconstruct the missing orbital history. See [Accreto's independent tests](https://accreto.tre.systems/stability).

### WebGPU field

The [compute shader](web/field.wgsl) evaluates a grid of massless probes in the host's XY plane. At position x, with host-relative planetary positions rᵢ, the dimensionless field is

    |x|² × ‖ Σᵢ (mᵢ / M★) [ (rᵢ − x) / |rᵢ − x|³ − rᵢ / |rᵢ|³ ] ‖.

The second term accounts for the acceleration of the host. Colours span 10⁻⁶ to 10⁻¹ with half-decade contours. The scale clips the display only. The field is instantaneous. It does not integrate a test particle.

[WGSL's concrete floating-point types](https://www.w3.org/TR/WGSL/#floating-point-types) motivate a separate precision policy. WebGPU computes the grid in f32. For each result the app compares a 5 × 5 lattice with Rust f64, requiring absolute difference ≤ 10⁻¹⁰ + 10⁻³ × reference. Failure or lack of WebGPU selects the CPU. Cancellation, singularities and unsampled cells can still give inaccurate field values. Only the f64 solver advances the bodies.

## Files and reproducibility

Lab JSON uses the schema `accreto-lab/v1`. Each row in `state.rows` is [mass, x, y, z, vx, vy, vz] in barycentric units. The host is first. The file includes names, source metadata, revision, step settings and the parent run summary. The initial Cartesian rows are authoritative on import.

A checkpoint replaces these rows with the base solution at the cursor and records the Lab epoch. Reopening it starts a new run with a fresh conservation baseline and a step computed from the new initial periods. For exact replay of the original step sequence, reopen the original experiment with the same build. Floating point differences can accumulate across platforms.

The series CSV contains both resolutions at matched times, barycentric vectors, astrocentric elements and total conserved quantities in the model units. The grid CSV gives pixel-centre coordinates, epoch, field ratio and backend. Save the checkpoint at that epoch alongside the grid.

## Validation

[The reference test](tests/reference.py) sends identical initial Cartesian states to the release WebAssembly and REBOUND 4.6.0 IAS15 with ε = 10⁻¹¹. It compares every hundredth saved frame and the endpoint. At 256 requested steps per shortest period, the maximum sampled planet–host position errors against IAS15 are approximately

| System | Interval | h error, AU | h/2 error, AU | Ratio |
| --- | ---: | ---: | ---: | ---: |
| Warm Jupiter | 24 yr | 8.365 × 10⁻⁵ | 5.228 × 10⁻⁶ | 16.00 |
| Accreto 183000265 | 2 yr | 8.514 × 10⁻⁶ | 5.321 × 10⁻⁷ | 16.00 |

CI requires the finer error below 8 × 10⁻⁶ AU and a ratio between 14 and 18 on each fixture. The results constrain these short, smooth trajectories only. The browser's h versus h/2 figure uses more samples and a different comparator. IAS15 runs in the test suite.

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

Open [localhost](http://127.0.0.1:8789/). In another terminal, run `uv run tests/firefox.py --gpu` with a WebGPU-capable Firefox. The test compares exported grid cells with an independent Python sum and checks editing, playback, downloads, restarts and layout. Use `--headless` instead to allow CPU fallback.

Cloudflare Workers serves the static `dist/` directory on the custom domain in [wrangler.jsonc](wrangler.jsonc). A clean build embeds the current Git revision. After an authorised deployment, run `uv run tests/firefox.py https://accreto-lab.tre.systems/ --gpu`.
