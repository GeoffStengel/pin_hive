# PinHive Eco Node research

## Experiment 1 — partial idle baseline

**December 4, 2026.** The operator ran the Raspberry Pi 400 on Raspberry Pi OS 64-bit with Kubo v0.43.1 and no intentional content workload. The planned six-hour test ended early to conserve electricity. The completed analysis covers all **61 samples (0–60)** from **15:08:18 to 16:08:28 PST**, an elapsed time of **3,610 seconds**.

### Environment

- Kubo `lowpower` profile with `autoclient` routing, a 20/40 connection-manager threshold pair, and a 60-second connection grace period.
- A 1 GB configured repository target, 80% garbage-collection watermark, and automatic garbage collection enabled.
- NAT port mapping, relay service, and AutoNAT service disabled. Firewall active, SSH public-key authentication enabled, and the administrative API and gateway bound to localhost.

The repository target controls when Kubo attempts cleanup. Physical filesystem capacity and the amount of retained content are separate measures. Connection-manager thresholds guide trimming and can be exceeded. [Kubo storage settings](https://github.com/ipfs/kubo/blob/v0.43.1/docs/config.md#datastorestoragemax) · [Kubo lowpower profile](https://github.com/ipfs/kubo/blob/v0.43.1/config/profile.go)

### Full log analysis

| Measure | Result |
| --- | ---: |
| Combined incoming and outgoing traffic | **15,525,701 bytes** |
| Combined 30-day projection at the measured rate | **11.14754 GB** |
| Combined traffic in the six spike windows | **15,224,112 bytes (98.0575%)** |
| Combined traffic outside those windows | **301,589 bytes** |
| Quiet-period 30-day projection at the observed quiet rate | **approximately 0.309 GB** |

For each peak sample `n`, take the cumulative `TotalIn + TotalOut` at sample `n+2` and subtract the cumulative value at sample `n-1`. Each window spans three consecutive sample intervals, approximately three minutes. The windows do not overlap.

| Peak sample | Time, PST | Peak peer count | Window endpoints |
| ---: | --- | ---: | --- |
| 4 | 15:12 | 128 | 3–6 |
| 14 | 15:22 | 123 | 13–16 |
| 24 | 15:32 | 145 | 23–26 |
| 34 | 15:42 | 101 | 33–36 |
| 44 | 15:52 | 118 | 43–46 |
| 54 | 16:02 | 108 | 53–56 |

The full-interval projection scales 15,525,701 bytes over 3,610 seconds to 2,592,000 seconds. The approximate quiet projection uses 2,530 seconds outside the six nominal three-minute windows. Both use decimal GB. The quiet projection describes the intervals between spikes and does not establish a sustainable 2 GB per 30 days profile.

The concentration of traffic shows a strong temporal association with the recurring peer spikes. The cadence matches the default ten-minute DHT routing-table refresh in the library pinned by Kubo v0.43.1. The aggregate counters cannot identify which protocols carried the traffic or whether refresh, connection setup, or another activity drove the bursts. Provider announcements follow their own schedule. [Kubo DHT dependency](https://github.com/ipfs/kubo/blob/v0.43.1/go.mod) · [DHT refresh defaults](https://github.com/libp2p/go-libp2p-kad-dht/blob/v0.42.2/internal/config/config.go) · [Kubo provider schedule](https://github.com/ipfs/kubo/blob/v0.43.1/docs/config.md#providedhtinterval)

### Earlier 60-sample checkpoint

The earlier checkpoint ended at 16:07:28 PST, after 3,550 seconds. The table and projections below preserve the directional counters from that checkpoint. The full-log results above supersede its aggregate projection.

| Kubo counter | Start, bytes | End, bytes | Exact delta, bytes |
| --- | ---: | ---: | ---: |
| `TotalIn` | 18,640,573 | 30,107,892 | 11,467,319 |
| `TotalOut` | 5,159,991 | 9,186,487 | 4,026,496 |
| Combined | 23,800,564 | 39,294,379 | **15,493,815** |

The combined rate was approximately **4,364.455 bytes/s** over the sampled interval. Each projection multiplies the exact interval delta by the target duration in seconds and divides by **3,550**. Projected bytes are rounded to the nearest byte. MB and GB use decimal units.

| Projection at the measured rate | Incoming, bytes | Outgoing, bytes | Combined, bytes | Combined, decimal |
| --- | ---: | ---: | ---: | ---: |
| 1 hour (3,600 seconds) | 11,628,831 | 4,083,207 | 15,712,038 | 15.712 MB |
| 24 hours (86,400 seconds) | 279,091,933 | 97,996,973 | 377,088,906 | 377.089 MB |
| 30 days (2,592,000 seconds) | 8,372,757,985 | 2,939,909,192 | 11,312,667,177 | 11.313 GB |

The measurement covers the partial run. The projections assume that rate holds over each longer period. Kubo's counter scope differs from total WAN or billed ISP traffic. The **2 GB per 30 days idle target** remains a research objective. Compare longer traces with router or ISP counters before recommending a bandwidth profile. [PinHive bandwidth measurement scope](LOCAL_COMPANION.md#bandwidth-accounting-and-advisory-budgets)

### Other observations

- Final lifetime-average process CPU was **2.6%**. This is a lifetime statistic at the end of the test. Electrical consumption was not measured.
- Final temperature was **31.6 °C**, with no observed throttling.
- Reported repository disk usage increased from **168 KiB** to **180 KiB**.
- Earlier preliminary spot observations recorded approximately 105–120 MiB of process memory after startup and temperatures near 33–36 °C. Those figures are not interval averages.

### Planned 45-minute protocol-level measurement

Run this during normal Pi uptime with the existing Kubo v0.43.1 daemon and its local CLI environment. Keep the idle window free of intentional pinning, retrieval, or publication. For a separately planned ordinary startup, use `phase=startup` on the first line to record a ten-minute startup trace in its own file, beginning when the local RPC is ready. Record any interval before RPC readiness as unobserved. Start the `steady` capture after the startup period has settled. If the Pi is already in steady state, collect only the 45-minute steady trace.

The collector takes samples every 30 seconds and uses existing Kubo commands and standard shell tools. It writes a small private TSV in the home directory. It records actual Unix timestamps, aggregate bandwidth, separate WAN and LAN DHT counters, Identify and Identify Push, four Bitswap protocol variants, both relay v2 counters, and both connection and unique peer counts. Peer IDs and addresses are used only to calculate the counts and are omitted from the file. [Kubo bandwidth command](https://github.com/ipfs/kubo/blob/v0.43.1/core/commands/stat.go) · [Kubo swarm peers command](https://github.com/ipfs/kubo/blob/v0.43.1/core/commands/swarm.go) · [IPFS DHT protocol IDs](https://specs.ipfs.tech/routing/kad-dht/) · [libp2p Identify IDs](https://github.com/libp2p/go-libp2p/blob/v0.49.0/p2p/protocol/identify/id.go) · [Boxo Bitswap IDs](https://github.com/ipfs/boxo/blob/v0.43.0/bitswap/network/bsnet/internal/default.go) · [Circuit Relay v2 specification](https://github.com/libp2p/specs/blob/master/relay/circuit-v2.md)

```bash
phase=steady bash <<'BASH'
set -euo pipefail
umask 077
case "$phase" in
    steady) duration=2700 ;;
    startup) duration=600 ;;
    *) exit 2 ;;
esac

timeout 3s ipfs stats bw --enc=json >/dev/null
log=$(mktemp "$HOME/pinhive-eco-$phase.XXXXXX")
printf 'sample\tunix_s\tphase\tmetric\tvalue\n' > "$log"
printf 'Writing %s. Press Ctrl+C to stop the collector.\n' "$log"
trap 'printf "Capture stopped. Partial log: %s\n" "$log"; exit 130' INT

protocols=(
    /ipfs/kad/1.0.0 /ipfs/lan/kad/1.0.0
    /ipfs/id/1.0.0 /ipfs/id/push/1.0.0
    /ipfs/bitswap /ipfs/bitswap/1.0.0 /ipfs/bitswap/1.1.0 /ipfs/bitswap/1.2.0
    /libp2p/circuit/relay/0.2.0/hop /libp2p/circuit/relay/0.2.0/stop
)

row() {
    printf '%s\t%s\t%s\t%s\t%s\n' "$sample" "$(date -u +%s)" \
        "$phase" "$1" "$2" >> "$log"
}

bandwidth() {
    local metric=$1 result
    shift
    if result=$(timeout 3s ipfs stats bw --enc=json "$@" 2>/dev/null); then
        row "$metric" "$result"
    else
        row "$metric" error
    fi
}

start=$SECONDS
for ((sample=0; sample<=duration/30; sample++)); do
    due=$((start + 30 * sample))
    delay=$((due - SECONDS))
    if ((delay > 0)); then sleep "$delay"; fi
    if ((SECONDS - due > 5)); then continue; fi

    bandwidth aggregate
    if counts=$(timeout 3s ipfs swarm peers --enc=text 2>/dev/null | awk -F/ '
        NF == 0 { next }
        NF > 1 && ($(NF-1) == "p2p" || $(NF-1) == "ipfs") && $NF != "" {
            connections++; if (!seen[$NF]++) peers++; next
        }
        { invalid=1 }
        END {
            if (invalid) exit 1
            printf "{\"connections\":%d,\"uniquePeers\":%d}", connections, peers
        }'); then
        row peers "$counts"
    else
        row peers error
    fi
    for protocol in "${protocols[@]}"; do
        bandwidth "$protocol" --proto="$protocol"
    done
done
printf 'Capture complete. Log: %s\n' "$log"
BASH
```

**Manual stop.** Press **Ctrl+C** in the collector terminal. Keep the partial log and use only complete, timestamped observations from the same daemon run. The collector stops while Kubo continues to run.

**Traffic estimate.** At Experiment 1’s full-interval rate, a 45-minute capture corresponds to about **11.61 MB** of Kubo traffic, compared with **2.08 MB** per 45 minutes at the 2 GB per 30 days target. These are estimates for the node’s existing traffic, so actual bytes depend on spike timing and startup activity. The sampling calls are local and the log should be well under 250 KB. Ending the capture does not limit the daemon’s ongoing traffic.

**Review before choosing a change.** Calculate per-interval deltas from `TotalIn + TotalOut` for each metric. Keep startup and steady state separate, flag errors, late samples and counter resets, and compare the same timestamp windows around peer peaks. Use elapsed time, rather than sample offsets from Experiment 1, for the new 30-second trace. Protocol counters help attribute activity, but they do not account for all transport or HTTP traffic and should not be treated as a complete WAN total. Keep the **2 GB per 30 days** idle target as a research objective and compare router or ISP counters before recommending a profile. [PinHive bandwidth measurement scope](LOCAL_COMPANION.md#bandwidth-accounting-and-advisory-budgets)

### Pending Kubo review

The Pi daemon displayed an **unverified notification** that Kubo v0.43.2 or later may be available. Confirm the version against official release and security notes before considering an upgrade, and review compatibility with the tested release importer and local companion. Both nodes remain on their existing versions.
