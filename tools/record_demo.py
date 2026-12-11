"""Record the real Windows browser interface and export a 16:9 video with English captions."""
import argparse
import hashlib
import html
import re
import subprocess
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory

import imageio_ffmpeg
from playwright.sync_api import sync_playwright

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from browser import server
from verify_reference import published_sample


def capture(browser, url, scratch, reference):
    context = browser.new_context(viewport={"width":1440,"height":720}, record_video_dir=scratch,
                                  record_video_size={"width":1440,"height":720}, reduced_motion="reduce")
    origin = time.perf_counter()
    page = context.new_page()
    video = page.video
    page.goto(url, wait_until="networkidle")
    page.evaluate("document.documentElement.style.zoom='1.04'")
    cues = []

    def show(text, seconds):
        cues.append((time.perf_counter()-origin, text))
        page.wait_for_timeout(seconds*1000)

    show("A passenger display exceeds its 160 KiB host-payload allowance. Select the map’s 36 KiB change.", 5.8)
    page.locator('[data-target="/usr/share/lineboard/map.pgm"]').click()
    page.locator("#workspace").evaluate("e=>e.scrollIntoView({block:'center'})")
    page.locator('[data-node="after-line"]').click()
    show("The highlighted path starts at line 8. The inspector shows the actual buildfile declaration.", 5.7)
    page.keyboard.press("ArrowRight")
    show("The next step resolves the included target. Both revisions use the same destination path.", 5.0)
    page.keyboard.press("ArrowRight")
    show("The candidate file contains 102,415 bytes. Its SHA-256 fingerprint identifies the measured contents.", 5.9)
    page.locator('[data-node="difference"]').click()
    show("The two branches meet at the exact change: 102,415 minus 65,551 equals 36,864 bytes.", 5.9)
    with page.expect_download() as exported:
        page.locator("#save-trace").click()
    actual_trace=scratch/exported.value.suggested_filename
    exported.value.save_as(actual_trace)
    result=subprocess.run([sys.executable,"-B",str(ROOT/"tools/verify_trace.py"),str(actual_trace),
                           str(ROOT/"examples/r17.build"),str(ROOT/"examples/r18.build"),"--root",str(ROOT/"examples/payloads")],
                          check=True,capture_output=True,text=True)
    receipt=scratch/"independent-verification.html"
    trace_digest=hashlib.sha256(actual_trace.read_bytes()).hexdigest()
    receipt.write_text("""<!doctype html><html lang="en"><meta charset="utf-8"><title>Independent verification receipt</title><style>
    *{box-sizing:border-box}body{background:#f1f3e9;color:#193a2c;margin:0;font:22px/1.5 'Segoe UI',Arial,sans-serif}
    main{margin:75px auto;width:1120px}small{font:600 16px Consolas,monospace;letter-spacing:2px}h1{font-size:62px;letter-spacing:-3px;margin:12px 0}
    p{margin:12px 0}pre{background:#18362b;color:#edf5e3;padding:25px;border-radius:12px;font:23px/1.5 Consolas,monospace;white-space:pre-wrap}
    code{font:17px Consolas,monospace;overflow-wrap:anywhere}</style><main><small>LOCAL FILE · VERIFICATION RECEIPT</small>
    <h1>Independent Python check</h1><p>The verifier reopened the downloaded trace, both buildfiles and their source files.</p><pre>"""
    +html.escape(result.stdout.strip())+"</pre><p>Saved browser trace · "+html.escape(actual_trace.name)+"</p><code>SHA-256  "
    +trace_digest+"</code><p>Process exit code · "+str(result.returncode)+"</p></main></html>",encoding="utf8")
    page.goto(receipt.as_uri())
    show("This is the separate Python verifier’s actual output. It reopens the saved trace and original files.", 6.3)
    page.goto(url,wait_until="networkidle")
    page.locator("#inspect").click()
    page.locator('[data-target="/usr/share/lineboard/fallback.pgm"]').click()
    page.locator('[data-node="after-file"]').click()
    page.locator("#workspace").evaluate("e=>e.scrollIntoView({block:'center'})")
    show("The fallback has the same digest as the main map. It adds a second 102,415-byte payload.", 5.6)
    page.locator("#linked").click()
    page.evaluate("scrollTo(0,0)")
    show("The repaired candidate uses a QNX symbolic link. Its regular payload is now 104.1 KiB.", 5.3)
    page.locator('[data-target="/usr/share/lineboard/fallback.pgm"]').click()
    page.locator('[data-node="after-line"]').click()
    page.locator("#workspace").evaluate("e=>e.scrollIntoView({block:'center'})")
    show("Line 10 preserves the fallback path with a link. Dashed baseline steps mark its absence.", 5.4)
    page.locator("#open-inputs").click()
    page.locator("#before-file").set_input_files(ROOT/"examples/r17.build")
    page.locator("#after-file").set_input_files(ROOT/"examples/r18.build")
    page.locator("#folder").set_input_files(ROOT/"examples/payloads")
    show("Open your own buildfiles and payload folder. The browser reads and hashes them locally.", 5.4)
    page.locator("#load").click()
    page.wait_for_selector("#input-dialog",state="hidden")
    page.evaluate("scrollTo(0,0)")
    show("Reloading the real files reproduces the same 204.1 KiB total and the same repeated content.", 5.4)
    page.locator("#open-inputs").click()
    page.locator("#listing-mode").click()
    page.locator("#before-file").set_input_files(reference)
    page.locator("#after-file").set_input_files(reference)
    page.locator("#import-budget").fill("512")
    show("For post-build review, import dumpifs listings. Here both inputs are QNX’s published example.", 5.8)
    page.locator("#load").click()
    page.wait_for_selector("#input-dialog",state="hidden")
    page.locator("#filter").select_option("all")
    page.locator('[data-target="/proc/boot/procnto"]').click()
    page.locator('[data-node="after-file"]').click()
    page.locator("#graph").evaluate("e=>e.scrollIntoView({block:'center'})")
    show("The hexadecimal entry size converts to 180,268 bytes. A self-comparison shows the same listed size.", 6.0)
    page.locator("#text-trace summary").click()
    page.locator("#text-trace").evaluate("e=>e.scrollIntoView({block:'start'})")
    show("Every graph step also has a text equivalent. Listing sizes carry no content fingerprint.", 5.3)
    page.get_by_role("link",name="Codelab").click()
    show("The codelab includes the fixtures, the linked fix, and the commands to repeat the check on a licensed host.", 6.0)
    end = time.perf_counter()-origin
    context.close()
    return Path(video.path()),cues,end


def stamp(value, srt=False):
    base = 1000 if srt else 100
    seconds, fraction = divmod(round(value*base),base)
    hours,remainder = divmod(seconds,3600)
    minutes,seconds = divmod(remainder,60)
    return (f"{hours:02}:{minutes:02}:{seconds:02},{fraction:03}" if srt else
            f"{hours}:{minutes:02}:{seconds:02}.{fraction:02}")


def encode(raw,cues,end,scratch,output):
    start = cues[0][0]
    subtitles = []
    ass = ["[Script Info]","ScriptType: v4.00+","PlayResX: 1440","PlayResY: 810",
           "[V4+ Styles]","Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding",
           "Style: Caption,Arial,30,&H00F4F8EE,&H00F4F8EE,&H00182D24,&H00182D24,0,0,0,0,100,100,0,0,1,0,0,2,52,52,13,1",
           "[Events]","Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text"]
    for index,(offset,caption) in enumerate(cues):
        first = offset-start
        last = (cues[index+1][0] if index+1<len(cues) else end)-start
        subtitles.append(f"{index+1}\n{stamp(first,True)} --> {stamp(last,True)}\n{caption}\n")
        ass.append(f"Dialogue: 0,{stamp(first)},{stamp(last)},Caption,,0,0,0,,{caption}")
    (scratch/"captions.ass").write_text("\n".join(ass),encoding="utf-8")
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-hide_banner","-loglevel","error","-y","-ss",f"{start:.3f}",
                    "-i",str(raw),"-t",f"{end-start:.3f}","-an","-vf","pad=1440:810:0:0:color=0x162e26,ass=captions.ass",
                    "-c:v","libx264","-preset","fast","-crf","17","-pix_fmt","yuv420p","-movflags","+faststart",
                    str(output/"ifs-budget-demo.mp4")],cwd=scratch,check=True)
    info=subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-hide_banner","-i",str(output/"ifs-budget-demo.mp4")],
                        capture_output=True,text=True,errors="replace")
    match=re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)",info.stderr)
    if match:
        h,m,s=match.groups()
        actual=int(h)*3600+int(m)*60+float(s)
        subtitles[-1]=subtitles[-1].replace(stamp(end-start,True),stamp(min(end-start,actual),True))
    (output/"ifs-budget-demo.srt").write_text("\n".join(subtitles),encoding="utf-8")
    print(f"Actual browser recording: {end-start:.2f}s, 1440×810, {len(cues)} caption segments.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    folder = parser.parse_args().output.resolve()
    folder.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory() as name, server() as url, sync_playwright() as runner:
        scratch = Path(name)
        reference = scratch/"qnx-published-example.txt"
        reference.write_text(published_sample(),encoding="utf-8")
        browser = runner.chromium.launch(channel="chrome",headless=True)
        try:
            raw,cues,end = capture(browser,url,scratch,reference)
        finally:
            browser.close()
        encode(raw,cues,end,scratch,folder)


if __name__ == "__main__":
    main()
