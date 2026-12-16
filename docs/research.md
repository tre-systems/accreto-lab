# What survives a giant planet’s passage?

The useful comparison is between systems with the same initial solids and different physical assumptions. A surviving body in one run can be a consequence of a gas prescription, a different encounter history or a numerical error. A researcher needs the initial state, the clock, the force model and a matched numerical control to tell these possibilities apart.

## Reading Martyn Fogg

The book material here covers the available [opening chapter of *Terraforming: Engineering Planetary Environments*](https://www.academia.edu/4197897/Chapter_1_Introduction) (1995) and the [abstract of Fogg’s chapter in *Engineering Earth*](https://doi.org/10.1007/978-90-481-9920-4_124) (2011). Fogg asks what conditions allow an environment to support life over long times. An orbital calculation can supply a history of distances from a star. It has no information about atmospheric retention, surface water or a biosphere without additional models. Lab therefore reports dynamical measurements and leaves habitability unclassified.

The following studies by Martyn J. Fogg and Richard P. Nelson give more direct experimental requirements.

| Study | What the comparison measures | Implication for a research tool |
| --- | --- | --- |
| [Oligarchic and giant impact growth (2005)](https://arxiv.org/abs/astro-ph/0507180) | A migrating half-Jupiter-mass giant partitions material differently as disk maturity and damping change. | Retain individual IDs, starting radii, masses and the distinction between embryos and planetesimals. Count surviving *mass* inside and outside the giant. |
| [Terrestrial planets in hot-Jupiter systems (2007)](https://arxiv.org/abs/astro-ph/0610314) | A viscously evolving disk, a gap and a cavity alter dissipation and the regeneration of an exterior disk. | Distinguish a prescribed giant path from one coupled to the disk. Record gas depletion and integrated orbital time separately. |
| [Effect of type I migration (2007), especially Table 3](https://arxiv.org/pdf/0707.2674#page=8) | Paired scenarios compare the fate of the solids with and without migration and associated damping. Resonances concentrate material during passage. | Change one prescription at a time. Account for surviving material, accretion by the star or giant and ejections. Track resonant angles alongside period ratios. |
| [Low-eccentricity warm Jupiters (2009)](https://arxiv.org/abs/0902.0052) | The final position of the giant matters for the distribution and later evolution of terrestrial bodies. | Separate the migration endpoint from subsequent gravitational evolution. Follow eccentricities, inclinations, encounters and the duration of survival. |

**The warm Jupiter preset tests only the last, gravitational part of this question.** Its three planets are illustrative. They are neither a published endpoint nor a recreation of the disk calculations. Accreto's [prescribed migration study](https://accreto.tre.systems/physics#fogg-nelson) is a separate experiment with compressed orbital time.

## Comparable tools

| Tool | Useful precedent | What Lab exposes or still lacks |
| --- | --- | --- |
| [Systemic Live](https://www.stefanom.org/systemic-live/) | Browser-based orbital work, numerical integrations and uncertainty estimation | Direct element editing and immediate plots. Lab has no radial-velocity fit, posterior samples or observational error model. |
| REBOUND [archives](https://rebound.hanno-rein.de/ipython_examples/Simulationarchive/), [integrators](https://rebound.hanno-rein.de/integrators/) and [MEGNO maps](https://rebound.hanno-rein.de/ipython_examples/Megno/) | Restartable states, choice of numerical method and quantitative chaos diagnostics | Lab exports Cartesian checkpoints and uses IAS15 as an external comparator. Its field is a force ratio. A chaos map needs variational equations or another validated indicator. |
| GENGA [hybrid solver](https://genga.readthedocs.io/en/latest/Integrator.html) and [outputs](https://genga.readthedocs.io/en/latest/Files.html) | GPU work, special handling for encounters and separate energy and event records | Lab separates its GPU grid from its f64 time evolution. A close-approach stop warrants a rerun with an encounter-capable solver. |
| [Swiftest](https://swiftest.readthedocs.io/en/latest/api.html) | Explicit collision models, restarts and structured simulation output | JSON and CSV serve small experiments. Large runs need chunked archives, event records and traceable remnant identities. |

## Criteria for a migration experiment

1. Establish encounter accuracy against an independent adaptive solver for controlled scattering and contact cases. Log minimum separations and stop reasons. Resolve the distinction between a physical impact and a numerical stop.
2. Start with matched initial conditions. For a prescribed giant path, specify a(t), e(t), the force law and the work done on the system. In a dissipative run the change in mechanical energy alone is a poor numerical diagnostic.
3. Add drag, disk evolution, type I drift and eccentricity and inclination damping as separately testable terms. Compare migration and damping times against analytic controls and document the particle interaction matrix.
4. Preserve ancestry through mergers, account for all mass sinks, and compare the mass partitions at equivalent physical epochs. Test both timestep and particle resolution. Use ensembles to report scatter across phases and seeds before interpreting a difference between prescriptions.
