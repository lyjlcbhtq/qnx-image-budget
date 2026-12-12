import copy
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
from verify_trace import build_inventory, listing_inventory, verify


class TraceVerification(unittest.TestCase):
    def setUp(self):
        self.trace=json.loads((ROOT/"examples/map-trace.json").read_text(encoding="utf8"))
        self.before=ROOT/"examples/r17.build"
        self.after=ROOT/"examples/r18.build"
        self.assets=ROOT/"examples/payloads"

    def check(self,t):
        return verify(t,self.before,self.after,self.assets)

    def test_authentic(self):
        self.assertEqual(self.check(self.trace),(65551,102415,36864,True))

    def test_direct_relative_sources_keep_the_same_identity_as_the_producer(self):
        with tempfile.TemporaryDirectory() as scratch:
            folder = Path(scratch)
            before_root, after_root = folder / "old", folder / "new"
            before, after = folder / "old.build", folder / "new.build"
            for root, payload in [(before_root, b"abc"), (after_root, b"abcde")]:
                (root / "bin").mkdir(parents=True)
                (root / "app").write_bytes(payload)
                (root / "bin" / "app").write_bytes(payload)
            for spelling, resolved in [("./app", "app"), ("bin/./app", "bin/app"),
                                       ("./bin//app", "bin/app")]:
                with self.subTest(spelling=spelling):
                    declaration = f"/bin/tool={spelling}"
                    before.write_text(declaration + "\n", encoding="utf-8")
                    after.write_text(declaration + "\n", encoding="utf-8")
                    output = subprocess.check_output([
                        "node", str(ROOT / "cli.mjs"), "build", str(before), str(after),
                        "--root", str(before_root), "--after-root", str(after_root),
                        "--trace", "/bin/tool",
                    ], encoding="utf-8")
                    proof = json.loads(output)
                    self.assertEqual(proof["nodes"][0]["literal"], declaration)
                    self.assertEqual(proof["nodes"][2]["source"], resolved)
                    self.assertEqual(verify(proof, before, after, before_root, after_root),
                                     (3, 5, 2, True))
                    # A different file with identical contents cannot replace the cited path.
                    proof["nodes"][2]["source"] = "bin/app" if resolved == "app" else "app"
                    with self.assertRaisesRegex(ValueError, "resolved host path differs"):
                        verify(proof, before, after, before_root, after_root)

    def test_modified_cited_line(self):
        self.trace["nodes"][3]["literal"]="/different=file"
        with self.assertRaisesRegex(ValueError,"cited source line"):
            self.check(self.trace)

    def test_changed_document_even_outside_the_cited_line(self):
        with tempfile.TemporaryDirectory() as scratch:
            altered=Path(scratch)/"changed.build"
            altered.write_bytes(self.after.read_bytes()+b"# reviewer note\n")
            with self.assertRaisesRegex(ValueError,"document fingerprint"):
                verify(self.trace,self.before,altered,self.assets)

    def test_changed_fingerprint(self):
        self.trace["nodes"][5]["sha256"]="1"*64
        with self.assertRaisesRegex(ValueError,"SHA-256"):
            self.check(self.trace)

    def test_changed_size_or_arithmetic(self):
        for index,field in [(5,"bytes"),(6,"deltaBytes"),(6,"candidateBytes")]:
            t=copy.deepcopy(self.trace)
            t["nodes"][index][field]+=1
            with self.assertRaises(ValueError):
                self.check(t)

    def test_wrong_resolved_file_and_graph_edge(self):
        for change in ["source","edge"]:
            t=copy.deepcopy(self.trace)
            if change=="source":
                t["nodes"][5]["source"]="standby-r18.pgm"
            else:
                t["edges"][0]["to"]="difference"
            with self.assertRaises(ValueError):
                self.check(t)

    def test_same_length_change_to_real_source_bytes(self):
        with tempfile.TemporaryDirectory() as name:
            assets=Path(name)/"payloads"
            shutil.copytree(self.assets,assets)
            chosen=assets/"map-r18.pgm"
            data=bytearray(chosen.read_bytes())
            data[-1]^=1
            chosen.write_bytes(data)
            with self.assertRaisesRegex(ValueError,"SHA-256"):
                verify(self.trace,self.before,self.after,assets)

    def test_changed_graph_node_role_or_support(self):
        for index,key,value in [(2,"role","target"),(3,"support","unknown"),(6,"side","after")]:
            t=copy.deepcopy(self.trace)
            t["nodes"][index][key]=value
            with self.assertRaises(ValueError):
                self.check(t)

    def check_listings(self, first, second):
        with tempfile.TemporaryDirectory() as scratch:
            left, right = (Path(scratch)/name for name in ("before.txt", "after.txt"))
            left.write_text(first, encoding="utf-16")
            right.write_text(second, encoding="utf-8")
            proof = subprocess.check_output(
                ["node", str(ROOT/"cli.mjs"), "listing", str(left), str(right), "--trace", "/maps/legend"],
                encoding="utf-8",
            )
            return verify(json.loads(proof), left, right)

    def test_listing_added_or_removed_destination(self):
        base = "Offset Size Name\n---- --- Root-dirent\n08 0c ./common\n"
        updated = base + "14 1a //maps/./legend\n"
        self.assertEqual(self.check_listings(base, updated), (0, 26, 26, True))
        self.assertEqual(self.check_listings(updated, base), (26, 0, -26, True))

    def test_listing_unreadable_row_preserves_unknown(self):
        base = "Offset Size Name\n08 0c common\n"
        updated = base + "14 1a /maps/legend\n"
        self.assertEqual(self.check_listings(base+"unreadable row\n", updated), (None, 26, None, False))

    def test_listing_unknown_is_never_an_addition_or_removal(self):
        partial = ROOT / "examples/listing-partial.txt"
        readable = ROOT / "examples/listing-readable.txt"
        for left, right, expected, false_change in (
            (partial, readable, (None, 26, None, False), "Added"),
            (readable, partial, (26, None, None, False), "Removed"),
        ):
            with self.subTest(first=left.name):
                output = subprocess.check_output([
                    "node", str(ROOT / "cli.mjs"), "listing", str(left), str(right),
                    "--trace", "/maps/legend",
                ], encoding="utf-8")
                trace = json.loads(output)
                self.assertEqual(trace["nodes"][-1]["change"], "Unverified")
                self.assertEqual(verify(trace, left, right), expected)
                trace["nodes"][-1]["change"] = false_change
                with self.assertRaisesRegex(ValueError, "classification"):
                    verify(trace, left, right)

    def test_listing_empty_inventory_preserves_unknown(self):
        base = "Offset Size Name\n---- --- Root-dirent\n"
        self.assertEqual(self.check_listings(base, base+"14 1a /maps/legend\n"), (None, 26, None, False))

    def test_repeated_target_is_unknown_even_when_the_first_row_can_be_read(self):
        before = "Offset Size Name\n10 10 /maps/legend\n"
        after = "Offset Size Name\n10 18 /maps/legend\n28 28 //maps/./legend\n80 20 /unique\n"
        self.assertEqual(self.check_listings(before, after),(16,None,None,False))
        self.assertEqual(self.check_listings(after, before),(None,16,None,False))
        rows,complete=listing_inventory(after.splitlines())
        self.assertFalse(complete)
        self.assertIsNone(rows["/maps/legend"])
        self.assertEqual(rows["/unique"],(4,128,32))
        records,complete=build_inventory("[search=.]\n/maps/legend=a\n//maps/./legend=b\n/unique=z")
        self.assertFalse(complete)
        self.assertIsNone(records["/maps/legend"])
        self.assertEqual(records["/unique"]["source"],"z")


if __name__=="__main__":
    unittest.main()
