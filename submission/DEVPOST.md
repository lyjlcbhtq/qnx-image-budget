# IFS Budget

## Elevator pitch

Select a QNX 8 image size change, follow its evidence graph to the original line and measured bytes, and save a trace an independent checker can reproduce.

## Inspiration

A larger embedded image often arrives as a single number. That number gives a release reviewer little direction. The entrant’s original design idea was an interactive graph that highlights a path back to its source, backed by real data and saved files another person can verify. OpenAI Codex developed the QNX application of that idea and devised the passenger-display example.

The example is a passenger information display with a bigger route map and a fallback path. IFS Budget makes each change visible at the stage where it can actually be measured.

## What it does

Open two QNX mkifs buildfiles and select their payload folders. Select a destination’s size change and follow its two graph branches from the original source lines through the included target and actual host files to the exact subtraction. Clicking a node highlights its upstream path and opens the raw declaration, full SHA-256 or measurement. The same seven steps are available through the keyboard and as ordered text. Missing evidence is explicitly marked.

Save the trace, then run the separate Python checker against the original inputs. It reopens the source documents, checks the cited lines, measures and rehashes the files, and recomputes the change independently of the JavaScript engine. The repository contains a verifiable saved example.

After a build, import two default dumpifs listings to compare their hexadecimal entry sizes. Optionally select the matching .ifs files to compare their exact on-disk lengths. The browser keeps selected files in memory. A dependency-free Node CLI runs the same analysis in CI and can export the full JSON report.

## How it was built

The browser and CLI share an original JavaScript engine. QNX-specific work includes per-line versus persistent buildfile attributes, search order, required and optional host sources, target paths, symbolic links and the structure of the default dumpifs table. Source and image measurements have separate fields. The Windows demonstration uses standard host tools and public QNX SDP 8.0 documentation.

All three Lineboard buildfiles and the real PGM map files were created during the hackathon. A small generator produces the graphics and computes the browser’s fixture inventory. OpenAI Codex wrote the QNX-specific implementation and fixture generator, developed tests and documentation, and produced the demonstration from the working host application.

## What the measurements showed

The original data-only fixture contains 69,727 regular host bytes. Its release candidate contains 209,006 bytes. The independently verified map trace shows 102,415 − 65,551 = +36,864 bytes. Opening the separate fallback destination reveals another 102,415 bytes at line 10, with the same SHA-256 as the main map. The revised buildfile replaces that duplicate with a QNX symbolic link and measures 106,591 regular host bytes.

The separate listing check passed QNX’s published worked example through the shipped parser. Its eight named entries sum to 388,596 bytes. Six structural records are distinguished from them. The Windows browser tests also cover user-provided files, exact image-length comparisons, report downloads and mobile layout. Physical image savings depend on the user’s built artifacts.

## What comes next

Licensed teams can use the codelab’s commands to generate their own before-and-after image files, then compare the changes observed on their actual target. Additional buildfile directives can be supported as new examples are verified against QNX tools.

## Submission fields

- Category — **Developer Tooling & Host Tools**.
- Bonus — **Best Codelab/Tutorial**. The standalone tutorial is `tutorial.html` on the same public site as the browser demo.
- Host — Windows developer workstation with a modern Chromium browser or Node.js 20+. The input formats target QNX SDP 8.0. The included data images do not require target hardware for host-side review. The demonstration uses no board, QEMU, or proprietary SDK execution.
- QNX evidence — Three `examples/*.build` files, real payloads in `examples/payloads`, `evidenceTrace` and both input parsers in `engine.mjs`, and independent checks in `tools/verify_trace.py` and `tools/verify_reference.py`.
- Try it — Select **map.pgm**, select the candidate’s **Line 8**, and follow the arrows through the target and measured file. Select the delta, then **Save trace**. The codelab explains how to check the download and how to compare the linked repair.
- Built with — JavaScript, Node.js, HTML, CSS, Web Crypto, Python, Playwright, FFmpeg.
- Public repository license — MIT.
- Demo video — `submission/ifs-budget-demo.mp4` with open English captions, plus a separate `submission/ifs-budget-demo.srt` subtitle file.
