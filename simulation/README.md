# QuickClick, SureClick and predictive RCS simulations

This runner compares two-switch QuickClick layouts, single-switch SureClick and predictive row-column scanning (RCS). It exercises the [QuickClick engine](../js/oneclick/engine/), [SureClick session](../js/nomon/session.js) and [RCS keyboard](../js/rowcol/rowcol.js) in Node. It does not drive the deployed website. For the changes that affect interpretation of older results, read the [fixes and recovery record](FIXES.md).

## Check a fresh checkout

Run these commands at the repository root. The simulator uses Node's built-in SQLite, WebSocket and test modules. We tested with Node 26. No browser, npm packages, study data or server are needed for these checks.

```sh
npm run test:sim
npm run sim -- plan
npm run sim -- plan --families eowfull
npm run sim -- --help
```

Before data preparation, `plan` shows counts only. The tests use synthetic inputs to exercise all three interfaces, including literal selection, prediction requests, repeated presses, retries, correction and reporting. Run `npm test` for the shared engine and word-policy regressions.

## Prepare the study inputs

Use Python 3.9 or later with the standard library. Supply two local files, either in the repository root with these names or via the paths below.

| File | Source and expected contents |
| --- | --- |
| `reddit-difficulty-rated-recommended-set.txt` | The tab-delimited recommended set from the [rated Reddit phrases study](https://keithv.com/pub/ratedphrases/gaines-rated-phrases.pdf). Use the original row order with 100 phrases per difficulty level. |
| `9nx48-osfstorage-archive.zip` | The [Bonaker et al. study](https://keithv.com/pub/nomonusability/bonaker_usability.pdf) materials from [OSF project 9nx48](https://osf.io/9nx48/). Leave the nested `User Data/text_entry_task.zip` intact. |

```sh
npm run sim:prepare
# Or supply both locations explicitly
npm run sim:prepare -- --phrases /path/to/recommended.txt --osf /path/to/archive.zip
```

[Preparation](prepare.py) splits the corpus with seed `20261218`, checks for overlap and retains only the 300 development phrases, 30 per difficulty. It rebuilds the five profiles' timing data. The resulting `test-results/layout-optimization/inputs.json` is local. Keep the source data, caches, traces and reports outside version control.

Run `npm run test:sim` again. The runner checks the split and timing fingerprints. Two additional tests check the archived phrase order and seeds across all three stages and run a previously stalled RCS block. No previous experiment output is required.

## SureClick

SureClick is opt-in. If you prepared the inputs before SureClick support, rerun `npm run sim:prepare` to add the follow-up presses. These commands preview the schedule without running trials.

```sh
npm run sim -- plan --families sureclick --stage pilot
npm run sim -- plan --families sureclick
```

The pilot schedules ten phrase trials at the browser defaults (`sureclick-s5-u0-fixed`). The screen crosses speeds 1–10, uniform weights of 0%, 0.1%, 1%, 5% and 10%, and fixed or adaptive smoothing. That gives 100 configurations and 60,000 trials on the same 60 development phrases, five profiles and two seeds. Use a fresh study name for any live run.

To regenerate the screen after the [frame rounding fix](FIXES.md#sureclick-simulator-frame-rounding), use the original prediction cache and prepared inputs. Check that `unresolved.json` is empty after replay. Verification checks reproducibility and can also reproduce a failed block.

```sh
npm run sim -- screen --families sureclick --name sureclick-corrected --offline --parallel
npm run sim -- verify --name sureclick-corrected --parallel
```

The [simulator](sureclick.mjs) aims for the target word whenever it appears. Otherwise it aims for the next character or the space after the word. Each press updates the scores and repositions the hands. The browser's winning margin determines how many presses a selection takes. Text and Undo history reset each phrase. Learning is enabled and carries across phrases within a block. The final selection's pending samples are accepted at the phrase boundary.

* **New target.** Use the profile's QuickClick first-press offsets and preparation model. Keys use letter preparation and word clocks use prediction preparation. The first menu is ready. Each subsequent selection starts from refreshed predictions with a fixed 200 ms delay that can overlap preparation. One request returns both character and word predictions. The run ends on the final press.
* **Same target.** Draw a follow-up offset and its paired readiness interval with replacement from that profile. The simulator averages the waiting time over the interval, including any missed noon crossings. Follow-ups incur no prediction delay. The draws are independent and the logs only identify the clock that won, so they cannot establish the intended target or reproduce correlations within a sequence.
* **Errors.** Try to undo an incorrect selection and restore the preceding text. Re-enter a suffix removed by an accidental Undo. Allow two retries after a spelling begins, then retain the error and continue. Three consecutive missed Undo attempts abandon the target. Additional presses needed for one clock to win do not count as retries.

With `--trace`, each press records the target, phase, sampled offset, modeled elapsed time, prediction delay and winner. Run `npm run test:browser` with a supported browser to compare a scripted simulation with the browser at every press.

## Run a pilot

A live run sends text and input evidence to the TextSlinger subword service specified in [server.json](server.json). The runner checks the server and worker identity against the study before sending prediction requests. The file records the worker's base configuration. Each word request overrides search to a beam of 8 and a maximum of 320 active hypotheses.

```sh
npm run sim -- plan --stage pilot
npm run sim -- pilot --name pilot-full
npm run sim -- verify --name pilot-full
npm run sim -- report --name pilot-full
```

The pilot runs eight settings on two phrases per profile, for 80 trials with action traces. Use it to check the pipeline. If a complete local prediction cache already exists, add `--offline` to the pilot command. A missing cached request stops an offline run. `verify` always replays the entire saved plan offline and compares the trial rows, digests and totals. `report` rebuilds summaries from saved blocks without rerunning trials.

Compare the four reports with the [pilot checksums](pilot.sha256). This check assumes the same prediction replies and default pilot settings. For the earlier nine-setting pilot use `c475a25:simulation/pilot.sha256`. The earlier Prefix checksums are at `1c63870:simulation/pilot.sha256`.

```sh
(cd test-results/layout-optimization/pilot-full && shasum -a 256 -c ../../../simulation/pilot.sha256)
```

## Screen and confirm settings

The [grid](grid.json) defines the settings. In [design.mjs](design.mjs), Original and Top share a simulated condition at each per-letter cap. The simulation cannot measure visual search differences between the two arrangements. Likely tests fixed counts from one through six, including five. [Top5 and Top6 were retired](FIXES.md#retiring-top5-and-top6). Choose `--families likely` for all 144 Likely settings. SpinX is an optional follow-up using the same settings as Spin.

**EOW Full with standard clock phases** is the only EOW condition in new pilots and screens. It retains evidence from the unrepeated letters during respelling. Use `--families eowfull` for its 24 settings, covering eight speed pairs and three uniform weights. The IDs remain `eowfull-default-…`. Remove `eowPhases` from custom grids. See the [decision and supporting results](FIXES.md#eow-selection-after-the-december-screen) for the earlier Prefix and shifted conditions.

| Screen | Settings | Matched phrase trials |
| --- | ---: | ---: |
| Default, including EOW Full and 140 RCS settings | 764 | 458,400 |
| SpinX follow-up | 384 | 230,400 |
| Combined | 1,148 | 688,800 |

Preview the entire comparison without contacting the server.

```sh
npm run sim -- plan --families grouped,likely,eowfull,spin,rcs,spinx
```

For a smaller example, run seven RCS blocks, resume the same study, then inspect the size of the confirmation run.

```sh
npm run sim -- screen --families rcs --name scan-v1 --limit 7
npm run sim -- screen --families rcs --name scan-v1
npm run sim -- verify --name scan-v1
npm run sim -- plan --stage confirm --from scan-v1
npm run sim -- confirm --from scan-v1 --name scan-confirm-v1
```

- **Screening** uses 60 development phrases, six per difficulty, replicates 2 and 3, and profiles A, B, C, D and F. Each setting has 600 trials in 60 blocks.
- **Confirmation** retests the union of shared and individual speed–error frontiers on all 300 development phrases and ten replicates, or 15,000 trials per setting. It includes the screen trials. Both stages are tuning results. The 700 held-out phrases remain unused.
- **Pairing** keeps phrase order and seeds identical across settings. Each ten-phrase block contains one phrase at each difficulty. QuickClick carries calibration through the block. RCS averages 16 preparation samples within each phrase trial. These samples share click draws and do not increase the participant or replicate counts.

Use `--grid FILE` for another grid or `--ids ID1,ID2` to select specific settings. With confirmation, IDs refer to the source screen. Use `--trace` to retain full actions. Traces can be large.

## Compare shared and personalized settings

The [December choices](validation.json) freeze the [three-metric shortlist](FIXES.md#retiring-top5-and-top6) before confirmation. Each family has one shared ID and one ID per profile. The shared choice runs on all five profiles. Each personal choice runs only on the profiles that selected it. Matching choices share the same trial rows.

```sh
npm run sim -- plan --stage confirm --assignments simulation/validation.json
npm run sim -- confirm --name validation --assignments simulation/validation.json --parallel --concurrency 8
npm run sim -- verify --name validation --parallel
```

Use `--assignments` with the current grid and a fresh study name. It uses explicit IDs independently of the archived runner and its automatic two-metric confirmation list. The plan records the choices, profile assignments, schedule and source fingerprint. The December list has 31 IDs across six families. There are 30 shared and 27 additional personalized setting/profile pairs. Each pair receives the same 300 development phrases and ten seeds, for **171,000 trials in 17,100 blocks**. This includes 6,840 screening trials, recomputed once. Only prediction replies can be reused across studies.

For this comparison, read `comparison.csv` for the two strategies in each family and `profiles.csv` for their individual results. Both include WPM, WER and presses per 100 reference characters. The `all` subset covers all 300 development phrases. The `unscreened` subset excludes all seeds of the 60 screening phrases, leaving 240 development phrases. Neither subset uses the held-out 700. Aggregates require complete results for all five profiles. Compare each profile's two rows at the same subset, including identical rows where the choices coincide. Check `unresolved.json` and the offline replay before interpreting results.

## Shared QuickClick defaults

The [browser defaults](../README.md#setting-letter-and-word-clock-speeds) use the corrected December screen after [selecting EOW Full](FIXES.md#eow-selection-after-the-december-screen) and [consolidating the ranked layouts](FIXES.md#retiring-top5-and-top6). For each layout, keep settings within 2% of the fastest mean WPM across the five profiles. Choose the lowest unrounded WER, then the fewest presses per 100 reference characters, then higher WPM. Use the full screening results for this choice. The two-metric confirmation shortlist can omit the lower-effort setting when two settings have equal WER.

| Browser layout | Shared configuration | WPM | WER | Presses per 100 reference characters |
| --- | --- | ---: | ---: | ---: |
| Original and Top | `grouped3-l1-w3-u0.01` | 3.811 | 0.352% | 51.59 |
| Likely | `likely6-l1-w3-u0.01` | 4.248 | 0.374% | 46.73 |
| EOW Full | `eowfull-default-l2-w5-u0.01` | 4.130 | 0.000% | 50.45 |
| Spin | `spin4x1-l2-w5-u0.01` | 4.273 | 0.132% | 48.76 |
| SpinX | `spinx4x1-l2-w3-u0.01` | 4.102 | 0.132% | 49.15 |

Original and Top share the same simulated selection policy. Each row covers 600 matched phrase trials and 23,410 reference characters, including spaces. These defaults are provisional. The simulations used two switches and development phrases. The browser also applies these defaults to the one-switch modes. The study grid continues to set speeds, prediction counts and uniform weights explicitly.

## Shared RCS defaults

The same selection rule across 140 predictive RCS settings chose `rcs7-s16-x400` with seven predictions, scan speed 16 and 400 ms of extra delay. It achieved 3.147 WPM, 0.396% WER and 90.52 presses per 100 reference characters on the development screen. In the [browser](../js/rowcol/config.js), extra delay decreases as the slider increases, so 400 ms corresponds to **First Row Scan Speed 8**. The simulation grid still tests all 140 settings.

## Resume safely

Each completed block is saved in a single SQLite transaction. Repeat the command with the same study name and settings to resume. An interrupted block runs again. A new plan needs a new study name if the source, inputs, configuration or trace options change. Moving the runner to `simulation/` changed its source fingerprint. Existing prediction caches still work. For studies started before the move, use the corresponding frozen code and cache to resume or replay them.

Use `--concurrency N` for 1–8 simultaneous requests (default 8). With `--parallel`, CPU threads share the same request limit. An optional `--queue FILE` orders the work using a JSON array of distinct `[configurationId, profile, replicate, block]` keys. Omit the queue to finish the remaining blocks.

The shared prediction cache is `test-results/layout-optimization/predictions.sqlite`. Cached replies are keyed by the model code hash and the full request, including lane, candidate count and search parameters. Live runs can import matching predictions from older local caches. Trial results belong to their own study.

## Read the results

Look under `test-results/layout-optimization/NAME/`.

| Output | What to check |
| --- | --- |
| `plan.json`, `progress.json`, `verify.json` | Settings, jobs, seeds, fingerprints, processing counts and replay status |
| `trials.sqlite` | Compressed phrase rows and block totals, including word outcomes and optional traces |
| `unresolved.json` | Blocks that hit a simulation guard. Check this even if processing finished. |
| `profiles.csv`, `shared.csv` | Complete individual results and settings with all five profiles |
| `frontiers.csv`, `finalists.json` | Within each family and profile, including the shared result, retain settings for which no other setting improves one metric without worsening the other. Ties remain. The completed screen writes the union of these IDs for confirmation. |

WPM counts entered characters in groups of five, including internal spaces and excluding the final automatic space. The denominator uses modeled time with a fixed 200 ms recognition delay. Shared WPM is the arithmetic mean of the five profile rates. WER divides total word insertions, deletions and substitutions by total reference words. The reports also include reference-character WPM, exact phrases, presses, retries, Undos, misses and abandoned targets. No WER cutoff is imposed.
