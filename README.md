# IFS Budget

IFS Budget is a local developer tool for QNX SDP 8.0 image filesystem (IFS) reviews. Select a byte change to follow its evidence graph across the baseline and candidate. Each branch connects the original buildfile line to its target and actual host file. The branches meet at the arithmetic behind the selected delta. The graph also supports default dumpifs listings. Supplying matching .ifs files makes the headline budget apply to their exact on-disk lengths.

## Follow and independently check a change

Select **map.pgm** in the example. Choose the candidate’s **Line 8** node to read the original declaration. Follow its arrow to the target, then to the measured host file and its full SHA-256 digest. Select the delta node to see **102,415 − 65,551 = +36,864 bytes**. Nodes can be selected by keyboard. Left and right follow the graph, up and down switch revisions, and **Read the full path as text** supplies an ordered alternative.

**Save trace** downloads the cited raw lines, both document fingerprints, the target, the measured file hashes and sizes, the six evidence links and the arithmetic. The repository includes the [actual saved example](examples/map-trace.json). A separate Python standard-library checker reopens the source documents and payload files independently of the JavaScript engine.

```console
python tools/verify_trace.py examples/map-trace.json examples/r17.build examples/r18.build --root examples/payloads
node cli.mjs build examples/r17.build examples/r18.build --root examples/payloads --trace /usr/share/lineboard/map.pgm
```

The Python result is `65551 -> 102415 bytes, delta +36864 bytes`. It checks input document identity using the UTF-8 encoding of the decoded text, including its original line endings, then looks up each cited line and hashes the measured file again. It independently handles explicit absolute target declarations, simple search paths and default named dumpifs rows, including a cleanly added or removed destination. It returns 1 when evidence differs and 3 for a partial or unsupported verification. A complete result returns zero.

An unreadable row prevents a listing from proving absence. Compare the [partial listing](examples/listing-partial.txt) with the [readable listing](examples/listing-readable.txt) in either order. The offset for `/maps/legend` is unavailable in one listing, so its change is **Unverified** and the byte delta is **Unmeasured**. The common entry still has a measured delta of zero. The independent checker returns 3 for the partial trace and rejects a contradictory Added or Removed label.

If a listing declares the same destination twice, its per-destination byte change stays unmeasured. Other uniquely identified destinations and any measured whole-image length remain available. [Worked example](submission/VALIDATION.md)

## Run the browser

From the repository root, use Python 3 to serve the static files. Open the local address printed below in a modern browser. Node.js 20 or newer runs the command line and the tests. The application has no runtime packages to install.

```console
python -m http.server 4173 --bind 127.0.0.1
```

Open [http://127.0.0.1:4173/](http://127.0.0.1:4173/) for the built-in review or [the ten-minute codelab](tutorial.html) for an example from initial regression to post-build verification. Select **Open files** for your own buildfiles or listings. The browser reads files in memory, uses no telemetry or browser storage, and has a content security policy that disables network connections from application code. Reload to discard your comparison. JSON exports include cited source lines, target paths, relative source names, sizes and hashes. Inspect them before sharing a report.

## Reproduce the example

```console
node cli.mjs build examples/r17.build examples/r18.build --root examples/payloads
node cli.mjs build examples/r18.build examples/r18-linked.build --root examples/payloads --budget 163840 --fail-budget
node --test tests/engine.test.mjs
```

| Original Lineboard fixture | Measured host bytes | Against 163,840 B |
| --- | ---: | ---: |
| R17 | 69,727 | 94,113 B available |
| R18 | 209,006 | 45,166 B over |
| R18.1 linked | 106,591 | 57,249 B available |

The R18 route map and fallback each contain 102,415 bytes and have the same SHA-256 fingerprint. The linked revision replaces one regular payload with an explicitly declared QNX symbolic link while preserving its target path. These are measurements of real generated files in this repository. The host subtotal excludes image headers, link records, alignment and compression.

The preloaded browser example uses a manifest derived from these exact files. Run `node examples/generate.mjs` to regenerate the original binary PGM transit maps and the manifest. The test suite compares every manifest entry to the corresponding disk contents. Local imports read and hash the chosen files directly. For before and after working trees in different locations add `--after-root PATH` or choose a second payload folder in the browser.

## Compare post-build artifacts

```console
dumpifs before.ifs > before.txt
dumpifs after.ifs > after.txt
node cli.mjs listing before.txt after.txt --before-image before.ifs --after-image after.ifs --budget 1048576 --json
```

Obtaining a new QNX dump requires a licensed installation of dumpifs. Existing text captures can be reviewed on the host without the QNX software. This reader accepts the default `Offset Size Name` listing in UTF-8 or BOM-marked UTF-16. Its size and offset columns are interpreted as hexadecimal. It separates structural records from named entries and flags unexpected rows. Pairing image files and listings is manual. CI supports `--fail-budget` with exit codes 0 within budget, 2 over, 3 incomplete and 1 invalid input.

## QNX-specific implementation and scope

- [engine.mjs](engine.mjs) handles global versus per-entry attributes, explicit `target=source` mapping, quoted names, `search=.` and portable `${PFS}`-delimited paths, required versus optional files, links, directories, FIFOs, `sha256=`, and the documented name prefix for straightforward relative targets. It separates inline/bootstrap/script data from regular file inputs.
- The file reader treats the selected folder as mkifs’s current working directory. For a relative source with a directory component it tries the working directory before declared search paths. Bare names use those search paths. Implicit MKIFS_PATH, external paths, expressions, unsupported global attributes, includes, source directory expansion, generated entries and repeated destinations produce diagnostics and can withhold a complete budget verdict. This tool does not compile or validate a whole BSP. [QNX mkifs](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html)
- [examples](examples) contains three original data-only buildfiles and real, project-owned host payloads. These artifacts target the QNX 8.0 mkifs format. The supported execution platform for IFS Budget itself is a development host. The demonstrated host was Windows using Node.js and Chromium. No QNX board, virtual machine, or proprietary compiler was used to produce the measured example.
- [tools/verify_reference.py](tools/verify_reference.py) downloads the public worked listing from the official QNX 8 documentation on explicit invocation and checks it using the production parser. The tutorial contains an optional licensed-host procedure to generate real local images. [QNX dumpifs](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/d/dumpifs.html)

## Validation and provenance

See [the verification record](submission/VALIDATION.md) and [the codelab](tutorial.html). The entrant originated the interactive graph concept, including highlighting a path back to real evidence and saving files another person can verify. OpenAI Codex developed the QNX-specific implementation, designed the passenger-display fixture, wrote code and tests, and helped produce the documentation and demonstration during the December 2026 hackathon. The public QNX documentation supplied format facts and the independently checked listing. The repository contains no vendor binaries, SDK, commercial assets or embedded copies of the published listing.

The source and project-owned fixtures are licensed under the [MIT License](LICENSE).
