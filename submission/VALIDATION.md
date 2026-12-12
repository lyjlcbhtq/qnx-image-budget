# IFS Budget verification

## Observed on Windows, December 10–11, 2026

- The CLI read the five supplied payload files from disk. R17 measured 69,727 bytes, R18 measured 209,006 bytes, and the linked revision measured 106,591 bytes. The duplicate pair measured 102,415 bytes each. R18’s non-duplicate map enlargement was 36,864 bytes.
- The Node suite passed all 37 tests. Coverage includes the actual fixture files, search order, scoped attributes, SHA-256 mismatches, optional versus required files, links, equal-length edits, unknown grammar, partial data, hexadecimal parsing, UTF-16 input, budget exit behavior and all seven evidence nodes with their six directed links.
- The browser's saved map trace matched the checked-in JSON example. A separate Python implementation opened the two original source documents, checked their canonical SHA-256 identities and verbatim line 8, rehashed the original maps and recomputed 102,415 − 65,551 = +36,864 bytes. Eight independent verification tests passed. They include a same-length change to a real copied binary, tampered source lines, altered node roles, changed document bytes, a different path to byte-identical data and tampered arithmetic.
- The graph's desktop branch highlighting, six rendered edges, keyboard navigation, seven-step text equivalent, Save trace download and responsive vertical mobile arrangement were checked in headless Windows Chromium. The graph and exported trace derive from the same evaluator output.
- The final MP4 decodes as 1440 × 810, 25 fps H.264 and runs 86.80 seconds. Its 15 English-captioned sections were inspected. The verification receipt shown in the film contains the actual independent checker output for the actual browser download. That trace is byte-identical to `examples/map-trace.json` with SHA-256 `7177ffb3702283ce2b03b191423e166304b13f0a83cf1dd8f744bb4dfe7fbed2`.
- The published QNX SDP 8 dumpifs example was fetched directly from the QNX documentation and parsed by the production CLI. It produced eight named entries totaling 388,596 bytes, six structural rows, and a zero size delta against itself. The reported procnto size was 180,268 bytes at offset 0x7000. The transcript is fetched on demand. [QNX worked example](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/d/dumpifs.html)
- Headless Chrome on Windows ran the desktop workflow, the 390-pixel mobile layout and the 3:2 capture viewport. The tests selected real files through browser inputs, compared locally generated buildfiles, opened both input modes, changed the budget, exercised a missing-image error, downloaded JSON, followed the codelab link, checked horizontal overflow, and observed zero HTTP requests between local artifact selection and export.
- The controlled listing import test used authored text fixtures and two ordinary byte-count fixtures of 4,096 and 6,144 bytes. It verified that a 6,144-byte physical-file result can coexist with 32 named-entry bytes. That test does not claim the byte-count fixtures are valid QNX images.
- The browser includes a 256 MiB per-file hashing limit and 4 MiB buildfile / 16 MiB listing limits. The CLI hashes regular host files incrementally. Source names outside the selected scope and unsupported directives produce diagnostics.

## Reproduce

```console
node --test tests/engine.test.mjs
python tests/test_verify_trace.py
python tools/verify_trace.py examples/map-trace.json examples/r17.build examples/r18.build --root examples/payloads
node cli.mjs build examples/r17.build examples/r18.build --root examples/payloads
node cli.mjs build examples/r18.build examples/r18-linked.build --root examples/payloads
python tools/verify_reference.py
python tests/browser.py --screenshots submission/screenshots
```

The optional reference check needs network access to the official QNX documentation. Browser QA needs Python Playwright and desktop Chrome installed. The demo capture additionally uses imageio-ffmpeg and Playwright’s video recorder. None are runtime dependencies for the static browser reviewer.

## Measurement boundary

The project was run and captured on its intended Windows host. The original buildfiles represent data-only QNX 8 image inputs. No proprietary QNX SDK, target board or QEMU instance was used to compile or boot them. The codelab includes examples for users with a valid licensed installation of mkifs and dumpifs. For the named-entry parser, the official documentation example supplies the independently verified vendor output.

## Published copy, December 11

The original Pages release omitted the graph renderer and its stylesheet. A new anonymous browser session on the published revision e7fc689 loaded both, selected the candidate buildfile line and displayed its original declaration. A separate Windows Chrome run passed the desktop and mobile workflows, both file imports, the exact +36,864-byte delta, the JSON export and the offline-file privacy check. Pass `--url https://lyjlcbhtq.github.io/qnx-image-budget/` to `tests/browser.py` to repeat this check. [Public evidence graph](public-evidence-graph.jpg)

Independent receipt verification now also recognizes an added or removed destination in a complete default dumpifs listing. A malformed or empty inventory preserves the unknown state. The fixture exchanges a UTF-16 list with a UTF-8 list and verifies +26 and −26 bytes. The Python suite passes 11 tests. The official QNX reference still gives eight named entries and 388,596 bytes.

## December 12 · Conflicting destinations

A candidate listing named `/map.dat` twice with sizes of 24 and 40 bytes. An earlier release used its first occurrence to report growth of eight bytes, and the Python verifier accepted that trace. The workbench now marks the destination unverified and its size change unmeasured. The independent verifier rejects the old receipt. A separate, unambiguous `/manual.dat` still shows its measured one-byte increase. File lengths supplied for an entire image remain independently measurable. The real QNX documentation example still totals 388,596 bytes across eight named entries.

The integrated release passed 38 JavaScript and 12 Python tests. In a real browser, importing both synthetic listings showed both outcomes in the same comparison. Selecting the ambiguous item also marked its delta node unmeasured. [Browser evidence](duplicate-destination-dec12.jpg)

The public site served the same behavior after deployment. Selecting the repeated destination returned an unmeasured change, while the distinct manual showed +1 B. [Public workbench screenshot](public-duplicate-dec12.png)

## December 12 · Independent verification of relative source paths

A buildfile that declared `/bin/app=./app` produced a valid three-byte receipt, but the Python verifier rejected it because it compared the literal `./app` with the producer's resolved path `app`. The verifier now normalizes the spelling of the relative path after applying its existing path restrictions. The raw declaration remains available as the cited evidence.

A regression creates real payload files under separate baseline and candidate roots, exports a CLI trace, and verifies three path spellings including `./app` and `bin/./app`. Each yields 3 → 5 bytes. Substituting a different path to identical bytes still fails. A separate command-line check paired a UTF-16 baseline with a UTF-8 candidate. The verifier accepted the two-byte increase and rejected a same-length modification. The budget gate returned 0 at a limit of five bytes and 2 at four. All 38 JavaScript tests and 13 Python tests passed locally.

The in-app browser then read two real files through the normal import form with a shared payload directory. The baseline mapped /bin/app to ./old-app (3 bytes). The candidate mapped it to ./new-app (5 bytes). The browser showed +2 B. Its downloaded 2,570-byte Save trace document passed this Python verifier using the original files. [Browser result](relative-path-browser.jpg)
