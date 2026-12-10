import copy
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
from verify_trace import verify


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


if __name__=="__main__":
    unittest.main()
