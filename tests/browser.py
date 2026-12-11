"""Exercise the complete Windows browser workflow. Pass --screenshots DIR for gallery PNGs."""
import argparse
import base64
from io import BytesIO
import json
import subprocess
import sys
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def server():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ROOT)) as http:
        worker = Thread(target=http.serve_forever, daemon=True)
        worker.start()
        try:
            yield f"http://127.0.0.1:{http.server_port}/"
        finally:
            http.shutdown()
            worker.join()


def capture(page, folder, name):
    if folder:
        page.screenshot(path=str(folder / name), animations="disabled")


def imports(page, left, right, folder=None):
    page.locator("#open-inputs").click()
    page.locator("#before-file").set_input_files(left)
    page.locator("#after-file").set_input_files(right)
    if folder:
        page.locator("#folder").set_input_files(folder)


def desktop(browser, url, folder, scratch):
    context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.5)
    page = context.new_page()
    errors, outgoing = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda line: errors.append(line.text) if line.type == "error" else None)
    page.on("request", lambda request: outgoing.append(request.url))
    page.goto(url, wait_until="networkidle")
    expect(page.locator("#status")).to_have_text("Over budget")
    expect(page.locator("#amount")).to_have_text("204.1 KiB")
    expect(page.locator("#detail")).to_contain_text("102,415 B")
    assert page.locator("#bar-after").bounding_box()["width"] > page.locator("#bar-before").bounding_box()["width"]
    assert all(urlsplit(item).netloc == urlsplit(url).netloc for item in outgoing if urlsplit(item).scheme in {"http", "https"})
    capture(page, folder, "01-candidate.png")
    outgoing.clear()
    page.locator("#inspect").click()
    expect(page.locator("#filter")).to_have_value("copies")
    expect(page.locator(".dest-row")).to_have_count(2)
    page.locator('[data-target="/usr/share/lineboard/map.pgm"]').click()
    expect(page.locator("#detail")).to_contain_text("r18.build, line 8")
    expect(page.locator(".trace-node")).to_have_count(7)
    expect(page.locator("#trace-links > path")).to_have_count(6)
    page.locator('[data-node="after-line"]').click()
    expect(page.locator("#active-fact")).to_contain_text("/usr/share/lineboard/map.pgm=map-r18.pgm")
    page.keyboard.press("ArrowRight")
    expect(page.locator('[data-node="after-target"]')).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(page.locator('[data-node="after-file"]')).to_be_focused()
    expect(page.locator("#active-fact")).to_contain_text("facab0da82d8f1af")
    expect(page.locator('[data-ancestry="true"]')).to_have_count(3)
    page.locator("#workspace").evaluate("e=>e.scrollIntoView({block:'center'})")
    capture(page, folder, "02-fingerprints.png")
    page.locator("#text-trace summary").click()
    expect(page.locator("#text-trace li")).to_have_count(7)
    expect(page.locator("#detail")).to_contain_text("102,415 B − 65,551 B = +36,864 B")
    page.locator("#text-trace summary").click()
    with page.expect_download() as downloaded:
        page.locator("#save-trace").click()
    tracefile=scratch/"browser-trace.json"
    downloaded.value.save_as(tracefile)
    assert tracefile.read_bytes()==(ROOT/"examples/map-trace.json").read_bytes()
    verified=subprocess.run([sys.executable,"-B",str(ROOT/"tools/verify_trace.py"),str(tracefile),str(ROOT/"examples/r17.build"),
                             str(ROOT/"examples/r18.build"),"--root",str(ROOT/"examples/payloads")],check=True,capture_output=True,text=True)
    assert "delta +36864 bytes" in verified.stdout
    page.locator("#linked").click()
    expect(page.locator("#status")).to_have_text("Within budget")
    page.locator('[data-target="/usr/share/lineboard/fallback.pgm"]').click()
    expect(page.locator("#detail")).to_contain_text("Symbolic link")
    capture(page, folder, "03-linked.png")
    page.locator("#edit-budget").click()
    page.locator("#budget-input").fill("100")
    page.locator("#budget-form button").click()
    expect(page.locator("#status")).to_have_text("Over budget")
    with page.expect_download() as downloaded:
        page.locator("#export").click()
    path = scratch / "download.json"
    downloaded.value.save_as(path)
    first = json.loads(path.read_text(encoding="utf-8"))
    assert first["afterTotal"] == 106591 and first["headroom"] == -4191
    assert str(ROOT) not in path.read_text(encoding="utf-8")
    inputs = scratch / "payloads"
    inputs.mkdir()
    (inputs / "known.payload").write_bytes(b"reviewed file")
    baseline = scratch / "base.build"
    baseline.write_text("[search=.]\n/a=known.payload", encoding="utf-8")
    candidate = scratch / "candidate.build"
    candidate.write_text("[search=.]\n/a=known.payload\n/b=known.payload", encoding="utf-8")
    imports(page, baseline, candidate, inputs)
    page.locator("#import-budget").fill("4")
    page.locator("#load").click()
    expect(page.locator("#amount")).to_have_text("26 B")
    expect(page.locator("#finger-title")).to_have_text("13 B repeated")
    expect(page.locator("#case-kind")).to_have_text("Local comparison")
    assert page.locator("#revisions").is_hidden()
    baseline_report, candidate_report = scratch / "base.txt", scratch / "candidate.txt"
    baseline_report.write_text("Offset  Size  Name\n0 10 /data/a\n10 a Image-directory\n", encoding="utf-16")
    candidate_report.write_text("Offset  Size  Name\n0 20 /data/a\n20 a Image-directory\n", encoding="utf-8")
    left_img, right_img = scratch / "base.ifs", scratch / "candidate.ifs"
    left_img.write_bytes(bytes(4096))
    right_img.write_bytes(bytes(6144))
    imports(page, baseline_report, candidate_report)
    page.locator("#listing-mode").click()
    page.locator("#before-image").set_input_files(left_img)
    page.locator("#load").click()
    expect(page.locator("#file-error")).to_contain_text("both matching")
    page.locator("#after-image").set_input_files(right_img)
    page.locator("#import-budget").fill("5")
    page.locator("#load").click()
    expect(page.locator("#metric")).to_have_text("Image file bytes")
    expect(page.locator("#amount")).to_have_text("6.0 KiB")
    expect(page.locator("#detail")).to_contain_text("32 B")
    expect(page.locator("#status")).to_have_text("Over budget")
    with page.expect_download() as downloaded:
        page.locator("#export").click()
    downloaded.value.save_as(path)
    last = json.loads(path.read_text(encoding="utf-8"))
    assert (last["afterListed"], last["afterTotal"], last["delta"]) == (32, 6144, 2048)
    assert not [item for item in outgoing if urlsplit(item).scheme in {"http", "https"}], outgoing
    assert not errors, errors
    page.get_by_role("link", name="Codelab").click()
    expect(page.get_by_role("heading", level=1)).to_have_text("Trace a QNX 8 image budget regression")
    expect(page.get_by_role("heading", name="Try it on a new revision")).to_be_attached()
    capture(page, folder, "04-codelab.png")
    context.close()


def small_and_cover(browser, url, folder):
    for width, height, scale, filename in [(390, 844, 2, "05-mobile.png"), (1200, 800, 1.5, "00-cover.png")]:
        context = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=scale)
        page = context.new_page()
        page.goto(url, wait_until="networkidle")
        expect(page.locator("#amount")).to_have_text("204.1 KiB")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if width == 390:
            page.locator("#graph").scroll_into_view_if_needed()
            expect(page.locator("#graph")).to_have_class("trace-grid vertical")
            page.locator('[data-node="after-file"]').click()
            expect(page.locator("#active-fact")).to_contain_text("102,415 B")
            page.locator(".evidence").evaluate("e=>e.scrollIntoView({block:'start'})")
            capture(page, folder, filename)
        page.locator("#linked").click()
        expect(page.locator("#status")).to_have_text("Within budget")
        page.locator("#open-inputs").click()
        expect(page.locator("#input-dialog")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.locator("#input-dialog")).not_to_be_visible()
        context.close()


def cover(browser, url, folder):
    """Typeset the gallery thumbnail around the live evidence graph and its original route map."""
    if not folder:
        return
    from PIL import Image
    output = BytesIO()
    with Image.open(ROOT / "examples/payloads/map-r18.pgm") as source:
        source.save(output, format="PNG")
    uri = "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")
    context = browser.new_context(viewport={"width":1200,"height":800}, device_scale_factor=1.5, bypass_csp=True)
    page = context.new_page()
    page.goto(url,wait_until="networkidle")
    expect(page.locator("#amount")).to_have_text("204.1 KiB")
    page.locator('[data-node="after-file"]').click()
    page.evaluate("""uri=>{
      const evidence=document.querySelector('.evidence');
      const mark=document.querySelector('.logo').cloneNode(true);
      document.body.innerHTML='<main class="poster"><header><span class="poster-brand"></span><span>QNX SDP 8.0 / Developer tool</span></header><section class="poster-hero"><div><h1>IFS Budget</h1><p>Trace an image budget change<br>to its buildfile line.</p></div><figure><img alt="Original Lineboard route map"><figcaption>map-r18.pgm · 320 × 320</figcaption></figure></section><section class="poster-grid"></section><footer><span>Lineboard passenger display</span><span>R17 → R18 · Original measured files</span></footer></main>';
      const brand=document.querySelector('.poster-brand');brand.append(mark,document.createTextNode('Image filesystem review'));
      document.querySelector('figure img').src=uri;
      document.querySelector('.poster-grid').append(evidence);
    }""",uri)
    page.add_style_tag(content="""
      .poster{height:800px;width:1200px;background:#f1f3e9;padding:39px 51px 27px;display:flex;flex-direction:column}
      .poster header,.poster-brand,.poster footer{display:flex;align-items:center;justify-content:space-between}
      .poster header{padding-bottom:19px;border-bottom:1px solid #bfcab8;font:600 16px var(--mono);color:#324d3e}
      .poster-brand{gap:11px}.poster .logo{width:35px;height:35px}
      .poster-hero{display:flex;justify-content:space-between;align-items:center;margin:25px 0 28px}
      .poster h1{font-size:114px;letter-spacing:-.088em;line-height:.97;margin:0 0 18px;font-weight:650}
      .poster-hero p{font-size:33px;line-height:1.12;letter-spacing:-.048em;margin:0;font-weight:510}
      .poster figure{margin:0;border-block:1px solid #b7c1b0;padding:9px 0 7px}
      .poster figure img{display:block;width:196px;height:196px;image-rendering:pixelated}
      .poster figcaption{font:550 10px var(--mono);margin-top:5px;color:#405947}
      .poster-grid{display:block}.poster-grid .evidence{background:#fcfcf6;padding:15px 20px 11px}.poster-grid .trace-node{min-height:61px}.poster-grid .trace-node strong{font-size:17px}.poster-grid .trace-node small{font-size:10px}.poster-grid .trace-node span{font-size:11px}.poster-grid .trace-head{border:0;padding:0}.poster-grid .trace-head h2{margin:0;font-size:22px}.poster-grid #text-trace,.poster-grid #save-trace{display:none}.poster-grid #active-fact{margin-top:9px}.poster-grid .detail-path{margin:0 0 8px}
      .poster .budget{padding:25px 24px 20px}
      .poster .budget .eyebrow{font-size:11px;letter-spacing:1.1px}
      .poster .fig{display:flex;align-items:baseline;gap:10px;margin:19px 0 22px}
      .poster .fig strong{font-size:52px}.poster .fig>span{font-size:12px}
      .poster .chart{gap:13px}.poster .plotrow{grid-template-columns:39px minmax(0,1fr) 70px;gap:8px}
      .poster .foot-metrics{margin-top:18px;padding-top:12px}
      .poster footer{border:0;margin:auto 0 0;padding:0;font:550 14px var(--mono);color:#425b4b}
    """)
    page.locator("figure img").evaluate("image => image.decode()")
    capture(page,folder,"00-cover.png")
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--url", help="Run the same workflow against a published copy of this workbench")
    args = parser.parse_args()
    folder = args.screenshots
    if folder:
        folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as scratch, server() as local_url, sync_playwright() as runner:
        url = args.url or local_url
        browser = runner.chromium.launch(channel="chrome", headless=True)
        try:
            desktop(browser, url, folder, Path(scratch))
            small_and_cover(browser, url, folder)
            cover(browser,url,folder)
        finally:
            browser.close()
    print("Browser checks passed: desktop, mobile, both import modes, changed budget, fingerprints, exact image lengths, JSON export, codelab and zero HTTP requests during local review.")


if __name__ == "__main__":
    main()
