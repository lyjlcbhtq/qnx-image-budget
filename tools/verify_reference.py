"""Apply the shipped parser to the published default dumpifs example without redistributing its transcript."""
import json
import subprocess
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, urlopen
from verify_trace import verify

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/d/dumpifs.html"


class Snippets(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []
        self.current = None

    def handle_starttag(self, tag, attrs):
        if tag == "pre":
            self.current = []

    def handle_endtag(self, tag):
        if tag == "pre" and self.current is not None:
            self.blocks.append("".join(self.current))
            self.current = None

    def handle_data(self, data):
        if self.current is not None:
            self.current.append(data)


def published_sample():
    parser = Snippets()
    with urlopen(Request(SOURCE, headers={"User-Agent": "IFS Budget reference check"}), timeout=35) as body:
        parser.feed(body.read().decode("utf-8"))
    sample = next((block for block in parser.blocks if "Image-directory" in block and "proc/boot/procnto" in block), None)
    if not sample:
        raise RuntimeError("The published example changed. Recheck it against the reference manually.")
    return sample


def main():
    sample = published_sample()
    with tempfile.TemporaryDirectory() as scratch:
        capture = Path(scratch) / "reference.txt"
        capture.write_text(sample, encoding="utf-8")
        run = subprocess.run(["node", "cli.mjs", "listing", str(capture), str(capture), "--json"],
                             cwd=ROOT, check=True, capture_output=True, encoding="utf-8")
        traced = subprocess.run(["node","cli.mjs","listing",str(capture),str(capture),"--trace","/proc/boot/procnto"],
                                cwd=ROOT,check=True,capture_output=True,encoding="utf-8")
        assert verify(json.loads(traced.stdout),capture,capture)==(0x2C02C,0x2C02C,0,True)
    report = json.loads(run.stdout)
    entries = {row["target"]: row["after"] for row in report["rows"]}
    # Independent, explicit expectations from the published hexadecimal table.
    expected_sizes = [0x8C, 0x5C, 0x14, 0x2C02C, 0x12AD0, 0xB66C, 0xD7FC, 0x7394]
    assert len(entries) == 8 and report["structural"]["after"] == 6
    assert report["afterTotal"] == sum(expected_sizes) and report["delta"] == 0
    assert entries["/proc/boot/procnto"]["bytes"] == 0x2C02C
    assert entries["/proc/boot/procnto"]["source"] == "offset 0x7000"
    assert all(row["change"] == "Same listed size" for row in report["rows"]) and report["afterCovered"]
    print(f"QNX SDP 8.0 published listing: 8 named entries; 6 structural rows; {report['afterTotal']} listed bytes; zero self-diff.")


if __name__ == "__main__":
    main()
