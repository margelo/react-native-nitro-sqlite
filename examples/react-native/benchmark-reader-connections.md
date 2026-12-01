# Compare reader connections

SQLite write-ahead logging (WAL) lets a reader keep its snapshot while another connection commits a write. SQLite still allows one writer at a time. An active reader can prevent a checkpoint from resetting the WAL. See the [SQLite WAL documentation](https://www.sqlite.org/wal.html).

The example app compares three ways to run the same queries through Nitro SQLite's existing async API.

| Readers | Connections |
| --- | --- |
| 0 | One connection handles both reads and writes. |
| 1 | One writer and one independently opened read-only connection. |
| 2 | One writer and two independently opened read-only connections. Reads alternate between the readers, and each burst rotates its starting reader. |

## Run the comparison

1. Build the React Native example in Release and install it on a physical iPhone or Android phone. Include a low-end Android phone. Use the same app build for all three variants on each phone.
2. Open **Benchmarks**. Enter the commit and device configuration in **Build or commit label**. Record the OS, charge level, thermal state, and whether the phone charges during the run. Keep brightness, network, and Android compilation state fixed. Close unrelated apps.
3. Select **Compare readers** and leave the app in the foreground. After **Finished reader comparison** appears, use **Share results** to save the JSON. Save an independent report for each phone.
4. Use a separate pass for platform energy profiling. Replay the same workload and record thermal state and power conditions. Compare per-variant windows using the order in the report and collect an idle baseline. Use the platform profiler's energy or power data when the device supports it. Process CPU time alone cannot measure battery cost.

The comparison uses two traces on a 32,000-message chat database. Each trace runs a sync transaction that inserts 400 messages and edits 100. Five bursts of four reads arrive 25 ms apart. The inbox-and-pages trace submits the sync before loading inboxes and indexed conversation pages. The history-search trace substitutes a substring search across messages for each inbox query and returns up to 200 matches. It submits the sync just after the first read burst so the single-connection writer starts behind a search. Each read must match its result before or after the commit, and the writer checks the final message, edit, and unread counts.

The app uses a scratch database with WAL and `synchronous=NORMAL` on the writer. It restores the seed and truncates the scratch WAL before every pass. After each reset, it runs every read on each participating read connection to warm those handles before measurement. It collects latency, CPU, and memory plus WAL size in separate passes. Reader handles stay open across those passes and close before the next sample. Setup, reset, and assertions sit outside the measured trace. Each workload runs six mirrored blocks, with the three variants rotating through the order. The JSON preserves the order of all 12 samples per variant. Compare the first and second zero-reader sample in each block to estimate drift when the connection count stays the same.

## Read the report

- `submittedOffsetMs` is when the benchmark submitted an operation relative to trace start. Check it against the 25 ms target spacing to detect timer delays.
- `connectionIndex` identifies the writer as 0 and independent readers as 1 and 2. The first query in successive bursts alternates between readers, so the expensive searches use both.
- `roundTripMs` starts when the operation is submitted to the managed API and includes transaction gating, native scheduling, SQLite work, result conversion, and JavaScript promise delivery. There is no benchmark queue between reads. Use a separate native trace to isolate SQLite execution time or native queue wait.
- `readLatencyP95Ms` is the 95th percentile of round trip within a trace. The write entry represents the whole sync transaction. `elapsedMs` includes the scheduled time between read bursts.
- `processCpuMs` measures process-wide user and system CPU during a separate replay. `memory` reports sampled peak process footprint on iOS or proportional set size on Android. Compare both the absolute peak and the increase over the baseline, since the sampler starts after the readers have opened. `peakWalBytes` is the largest sampled logical WAL file size in that replay. These memory and WAL samples can miss peaks between ticks. A missing sampler produces an unavailable result. A failed sampler or snapshot assertion stops the comparison and returns `status: "failed"`, an error, and all finished samples, including those in an incomplete block. **Share results** exports that partial report for diagnosis; do not combine it with completed runs.

The hypothesis is that two readers lower p95 read latency by at least 20% against one shared connection and by at least 10% against one independent reader on the history-search trace. The inbox-and-pages trace checks the cost when most reads finish quickly. Keep all successful samples. If the app backgrounds, the device throttles, or a trace fails its checks, record the reason and rerun the whole report.

For each device and trace, report the median and p95 across samples for timing, CPU, memory, and WAL size. Compare by block and bootstrap the median difference with a 95% confidence interval. Use the same block pairing for the zero-reader drift estimate. Treat an interval that includes zero or a difference within the drift as inconclusive. Adjust for multiple comparisons when using several metrics to make significance claims. Check write latency, peak memory, WAL size, and energy for regressions. The pool API proposed in [#401](https://github.com/margelo/react-native-nitro-sqlite/issues/401) depends on physical-device evidence, including an improvement over one independent reader.
