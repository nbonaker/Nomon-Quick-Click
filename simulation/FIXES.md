# Simulation fixes and recovery record

This record covers the December 2026 QuickClick and predictive RCS experiments. The [runner guide](README.md) describes how to repeat the comparison. The corrected screening data cover **1,244 settings and 746,400 matched phrase trials**, including all 140 RCS settings. Those results use development phrases. The held-out set was reserved for later evaluation.

## Why some earlier runs give different results

### Literal selection and unintended deletion

In early zero-noise trials the simulator could miss a word it had spelled correctly. It looked for a matching word prediction and retried or chose a fallback without checking the quoted literal. The [word policy](../scripts/word-policy.mjs) now selects a matching active prediction or literal before retrying. For example, a correctly spelled `a` is usable even when no word prediction says `a`. Spin and SpinX have no literal slot.

An accidental word-start Undo can delete an earlier word. The simulator now targets the deleted text before resuming the interrupted word, using Restore when available. A missed correction can insert another word, even the intended word in the wrong position. Each extra commit requires its own timed repair. The [word-policy tests](../tests/engine/word-policy.test.mjs) cover chained mistakes.

### Unusual click offsets

A few clusters of extreme offsets in the source logs produced implausible simulated spellings. We checked the original text-entry records. [Preparation](prepare.py) flags three patterns as possible recording artifacts.

- Selection numbering starts again at 1 within the same session.
- The previous two selections in the same session were both periods.
- A selection required multiple presses and every relative time was exactly zero.

These are heuristic exclusions. We did not discard a press solely because it was far from noon. The five profiles provided 2,484 first presses. We excluded 136 and retained 2,348.

| Profile | First presses | Excluded | Retained |
| --- | ---: | ---: | ---: |
| A | 535 | 30 | 505 |
| B | 1,279 | 69 | 1,210 |
| C | 342 | 18 | 324 |
| D | 209 | 13 | 196 |
| F | 119 | 6 | 113 |

The [sampler](./click-sampler.mjs) draws uniformly with replacement within a profile. It keeps the original record indices and draws again only when the sampled index is excluded. This preserves every unaffected paired draw. Repeated attempts at the same command get distinct draw keys.

### Comparing Spin searches

Spin adds log likelihoods for presses at the same position on successive passes. For example, six presses can represent two passes over a three-letter word. TextSlinger removes a common log scale within each request. Folding inputs changes that scale, so a ranking that works within one reply could favor the wrong word when mixed and folded replies were merged.

[Spin](../js/oneclick/engine/spin.mjs) now adds each reply's `removedEventLogScale` to each candidate exactly once before comparing lengths. The [request code](cache.mjs) checks the scale against the submitted events. All replies must arrive before ranking. Their arrival order cannot decide ties. A complete candidate must consume an integral number of passes. Nine presses allow three full passes over a three-letter word. A partial final pass can still supply a completion.

### Excessively long Spin requests

Repeated passes could make the ordinary search grow with the total press count and exhaust server resources. Spin now caps proposed word lengths at **24 characters**. After 24 presses, it stops sending the growing mixed request and continues folding all presses into shorter hypotheses. A second pass over a 14-letter word still contributes all 28 observations. The [Spin tests](../tests/engine/spin.test.mjs) cover the limit and score restoration.

The recovery run revisited both interrupted or skipped Spin cases and the 115 blocks previously flagged as unresolved. Previously successful blocks were also checked under the revised policy. No phrase was omitted from the final screen.

## How corrections are scored

A target gets **three spelling attempts**, including the initial attempt. Only the first letter of a pass spends an attempt. A word-start prediction, opening a menu, a missed Undo or a scan timeout does not. A Spin wrap starts a new pass. The same applies to typing after an explicit restart. RCS keeps a correct prefix and starts another attempt on the first re-entered letter.

After a failed third spelling the simulator keeps the actual result and continues with the next target. RCS finishes any remaining characters and delimiter without further correction on that pass. After three consecutive missed Undo selections the simulator abandons that target, retains the edits and elapsed time, and continues. A successful Undo breaks the streak. Opening the EOW menu is navigation. The reports count abandoned targets separately and score the actual output for WER.

A loop that makes no progress is a different failure. The guard allows up to `150 + 3 × (word length + 2)` QuickClick actions or RCS item selections per target. RCS also guards against 100 unsuccessful scan cycles for an item. A guard failure marks the [whole block](trial.mjs) unresolved. Later QuickClick phrases depend on the calibration left by earlier phrases. Dropping one would change that state and the matched trial set. A server error or failed assertion stops the run for investigation.

## Why RCS initially reported 134 of 140 settings

Six settings stalled on `economics` in phrase `reddit000270`, profile C, replicate 2, block 9, preparation sample 0. All used scan speed 20, one or two predictions and 200, 400 or 800 ms of extra delay.

1. An unintended Undo removed a space. A second miss selected Backspace while trying to replace it, deleting the preceding `r`.
2. Retyping `r` restored the correct prefix. Backspace and the new letter both added edit-history entries.
3. The simulator saw a deeper history and undid the correct `r` again. Each successful Undo reset the miss counter. Repair did not spend a spelling attempt, so the loop reached the guard at 183 item selections.

The [RCS repair policy](rcs.mjs) now keeps an addition that leaves a correct prefix of the pre-error text and restores only the missing suffix. The [regression test](runner.test.mjs) reproduces the two misses with `a e` and finishes in eight item selections across all six settings. The original cases finished in 28, 26 or 22 selections for the target, respectively. They retained the erroneous third spelling and continued. The repair did not grant a free correction.

The audit covered all 8,394 previously scored RCS blocks. Of 1,343,040 preparation samples, 395,469 had no misses. Replaying the other 947,571 found no changed repair decisions. The investigation fetched 372 missing prediction menus for newly reached text. The final recovery then reproduced all **960 samples** in the six blocks offline (six blocks × ten phrases × sixteen preparation draws).

The corrected baseline retained 48,714 blocks byte for byte and replaced six, giving 48,720 scored blocks. The additional settings changed neither the shared nor individual speed–error frontiers. The follow-up added 25,920 blocks for EOW Full and SpinX. There were no unresolved blocks in the combined screen.

## EOW selection after the December screen

**Decision, December 30, 2026.** Keep EOW Full with standard letter, word and menu phases for future optimization. Retire EOW Prefix and both optional Bonaker phase shifts, including the combined shift. The five Bonaker timing profiles and the preparation model still apply to every QuickClick layout.

The evidence comes from the corrected development screen. Each setting used the same 60 phrases, two seeds and five profiles. These are simulation results on a small tuning set. They do not establish a user preference or a held-out performance difference.

### Respelling evidence

After **Spell again**, both variants combine the old and new evidence at each repeated position. Starting with the first repeated letter, Full also uses the earlier evidence at positions still to come. Prefix ignores those positions until the user reaches them.

We compared the two modes at each of eight speed pairs and three uniform click weights with standard phases. Counts below use the shared results. Each row represents eight matched comparisons.

| Uniform weight | Full faster | Full used fewer presses | Full lower WER | Same WER | Prefix lower WER |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0% | 7 | 7 | 0 | 0 | 8 |
| 1% | 8 | 8 | 5 | 3 | 0 |
| 10% | 8 | 8 | 4 | 4 | 0 |

Prefix had an accuracy advantage at 0% uniform weight. Once settings could vary, every Prefix setting had a Full alternative at least as good on all three measures and strictly better on at least one. We maximized WPM and minimized WER and presses per 100 reference characters, including spaces and correction presses. This held for the shared results and each profile separately, with or without the shifted conditions. This three-measure check informed the EOW decision. The [runner's confirmation rule](README.md#screen-and-confirm-settings) still uses WPM and WER.

### Starting phases

The optional shifts rotate clocks together to change when they first reach noon. The letter shift was fitted at letter speed 2. The prediction and menu shifts were fitted at word speed 5. We paired each shifted setting with the standard phases at the same speeds, uniform weight and respelling mode. The table shows the mean relative change in shared WPM across pairs.

| Shift | Matched pairs | Mean WPM change |
| --- | ---: | ---: |
| Letters | 18 | +0.266% |
| Predictions and menu | 24 | −0.003% |
| Both | 6 | +0.258% |

No pair changed WER or total presses. The small changes in entry rate did not justify a separate timing option for EOW.

### Using the archived results

The original screen remains intact. For the EOW decision, we excluded all 48 `eow-` settings and the 24 shifted `eowfull-` settings **before** computing frontiers. We retained all 24 `eowfull-default-` settings and every other family. That left 1,172 settings and 703,200 matched trials including SpinX, before the Top6 retirement below. Retaining the same IDs lets us use the existing measurements without rerunning them.

Commit `1c63870` contains the previous grid and pilot checksums. Use the original frozen runner and cache to verify historical studies. The browser still supports `repeat=prefix`, `letterPhase=bonaker` and `wordPhase=bonaker` for comparison.

## Retiring Top5 and Top6

**Decision, December 30, 2026.** Use Likely for jointly ranked whole words and completions. Continue to screen one through six predictions, with the same limit at every word start and during spelling. Original and Top still use per-letter limits and separate pools.

Top5 was already identical to Likely with five predictions at matched speeds. The simulator shared one result under the `likely5-` ID. We removed the Top5 label and kept all 24 five-prediction settings. Top6 tested a different policy. It limited every word start to three predictions, then allowed six after the first letter. All three offered a separate literal during spelling.

### Evidence from the development screen

Each row uses 600 matched trials, 4,550 reference words and 23,410 reference characters. All three use a 1% uniform click weight. The last two rows isolate the word-start limit at matched speeds.

| Configuration | Letter / word speed | WPM | Word edits | WER | Presses per 100 reference characters |
| --- | --- | ---: | ---: | ---: | ---: |
| Likely 5 (former Top5) | 2/3 | 4.180 | 20 | 0.440% | 48.25 |
| Top6 (3 then 6) | 1/3 | 4.086 | 16 | 0.352% | 48.22 |
| Likely 6 | 1/3 | 4.248 | 17 | 0.374% | 46.73 |

Top6 saved one word edit relative to Likely 6. It was 3.8% slower and required 1.49 more presses per 100 characters. We pooled the 24 Top6 settings with the 144 Likely settings and computed the Pareto frontier for higher WPM, lower WER and fewer presses per 100 reference characters. Among settings within 2% of the fastest WPM, we chose the lowest unrounded WER, then the lowest press rate, then higher WPM. Fixed counts won for the shared setting and each of A, B, C, D and F. Profile C selected four predictions. The other four profiles and the shared setting selected six. This decision depends on the speed tolerance. The simulation does not measure the visual effort of reading a longer list.

### Using previous results

After the EOW exclusions above, remove the 24 `top6-` IDs and keep every `likely5-` ID. The active screen contains **1,148 settings and 688,800 trials** including SpinX. The corrected original screen remains intact. No surviving setting needs to be rerun.

For the three-metric validation shortlist, choose one setting per family for the shared result and one for each profile, then deduplicate IDs. Removing Top6 drops four distinct settings from 35, leaving **31** across Original/Top (5), Likely (4), EOW Full (5), Spin (5), SpinX (6) and RCS (6). This shortlist uses the selection rule above. The runner's automatic [confirmation list](README.md#screen-and-confirm-settings) still includes the full two-metric frontiers. Pass explicit IDs to select the shorter list.

The [old browser links](../README.md) retain their original timings, counts and report names. Use the frozen code and cache for historical replays. Commit `c475a25` contains the last nine-setting pilot before this change.

## SureClick multi-press baseline

The browser and [simulator](sureclick.mjs) share the same selection and editing code. SureClick now admits the highest-ranked eligible predictions across all letters before applying the 17-word limit. Previously, an earlier letter could crowd out a more likely completion. The three-word limit per letter and the original starting weights remain in effect.

Learn now gates both the collection and application of timing samples. Once a selection trains the distribution, its samples leave the pending queue. Previously, Undo could expose a previously learned selection and count its presses twice. A speed change rebuilds the timing distribution on the new grid and replays retained observations once, oldest first. Fixed smoothing remains the default. The optional adaptive mode corrects the sum of squared offsets and uses the estimated width for subsequent presses.

[Preparation](prepare.py) preserves the original first-press data and adds 6,043 eligible follow-ups from A, B, C, D and F. It excludes the same suspect selections as the first-press filter, requires consecutive presses within a selection at the same period, and drops intervals outside (0, 15] seconds or with no positive time to noon. For each press, subtract its signed offset from the inter-press time to locate noon. Assume readiness was uniform between the preceding crossing (clamped at zero) and that noon. The [timing model](README.md#sureclick) keeps the interval paired with its offset.

### SureClick simulator frame rounding

In the original screen at `f598447`, ten blocks stalled at the 100-press limit. Each stall began with a simulated press 1.4 seconds after repositioning. At speed 7 this happened 100 ms before noon, and at speed 9 it happened 180 ms after noon. Subtracting 35 simulated frames of 40 ms left a rounding error of about −2.22 × 10⁻¹⁶ seconds. A competing clock at frame zero then indexed timing bin −1, leaving its score undefined and preventing a winner. The browser measures elapsed time from timestamps and does not perform this subtraction.

The [simulator](sureclick.mjs) now clamps a negative frame remainder to zero only within floating-point rounding tolerance. It preserves signed press offsets, rejects invalid timing and stops immediately on a nonfinite active score. The 100-press limit is unchanged. [Regression tests](sureclick.test.mjs) cover both speeds and check that the competing clock uses bin zero.

We [regenerated the full screen](README.md#sureclick) offline on the 2070 using the saved predictions and the same settings, phrases, profiles and seeds. All 60,000 trials completed and reproduced exactly on a second replay. The fix recovered ten blocks. Of the 5,990 previously complete blocks, 5,818 were identical, 169 changed only in the recorded calibration and three changed in modeled time and press count (five fewer presses and 10.31 seconds less in total). No previously completed phrase changed its final text.

## Modeling choices to hold fixed in comparisons

- **Participants.** A, B, C, D and F are modeled separately. E did not perform text entry. G was left out of this comparison because of much greater timing variability. Aggregate results describe this selected group.
- **Timing.** Use the signed first-press offset in milliseconds relative to the ultimately selected clock. Do not scale by clock period. Only SureClick samples follow-up presses. The logs do not establish the intended target. Using Nomon timing for RCS is a proxy.
- **Preparation.** Estimate time to acquire a different clock separately from offset filtering. There are 1,132 letter and 739 prediction transitions. For each eligible transition, readiness is modeled uniformly between the previous and selected noon crossings, with a lower bound of zero. [QuickClick](input.mjs) integrates over opportunities missed before readiness. RCS uses 16 stratified preparation draws and aims for the middle of row and column highlights.
- **Calibration and phases.** QuickClick starts each block with mean delay 50 ms and standard deviation 120 ms. Committed words train the model. Undoing a word reverses its update. Text and Undo history reset per phrase. Calibration carries across the block. The [grid](grid.json) varies the uniform component of the click likelihood across 0%, 1% and 10%. All QuickClick families use the local Hybrid letter model.
- **Latency.** The initial menu is ready. Each subsequent prediction refresh uses a fixed 200 ms delay, which can overlap preparation. Parallel Spin requests count as one batch. The [driver](./quickclick.mjs) fetches EOW's separate complete search only if needed and assumes it is ready at menu entry. Estimated WPM excludes live server load. Request counts therefore cannot predict production throughput.
- **Recognition.** All layouts use subword search at 8/320. Ordinary QuickClick requests ask for up to 200 candidates, folded Spin and separate EOW complete searches up to seven. RCS requests the configured display count. The cache distinguishes these requests. EOW Full and SpinX retain the previously typed suffix while respelling.

When changing any of these choices, give the study a fresh name and compare matched trials. Keep the old plan, code and prediction cache with the original results.
