import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp,readFile,rm,writeFile,mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { analyzeBuildfile,analyzeListing,compare,decodeSource,evidenceTrace,formatBytes,inspectInput } from "../engine.mjs";
import { folderReader } from "../host.mjs";
import { builds,inventory } from "../examples/demo.mjs";

const root=fileURLToPath(new URL("../",import.meta.url)), demo=async key=>Object.hasOwn(inventory,key)?inventory[key]:null;
const analyze=text=>analyzeBuildfile(text,demo);
const listing=(rows)=>"  Offset Size Name\n"+rows;
const file=(text,elf=false)=>({kind:"file",bytes:Buffer.byteLength(text),sha:createHash("sha256").update(text).digest("hex"),elf});
const lookup=(obj)=>async key=>Object.hasOwn(obj,key)?obj[key]:null;

test("repeated destinations withhold only their own measurements in both directions",async ()=>{
  const baseline=analyzeListing(listing("0 10 /map.dat\n100 20 /manual.dat"));
  const ambiguous=analyzeListing(listing("0 18 /map.dat\n18 28 ./map.dat\n40 1 /map.dat\n100 21 /manual.dat"));
  for (const [before,after,side] of [[baseline,ambiguous,"after"],[ambiguous,baseline,"before"]]) {
    const report=compare(before,after);
    const map=report.rows.find(row=>row.target==="/map.dat");
    assert.deepEqual(map[side].conflictingLines,[2,3,4]);
    assert.equal(map.delta,null);
    assert.equal(map.change,"Unverified");
    assert.equal(report[side+"Listed"],33);
    assert.equal(report.rows.find(row=>row.target==="/manual.dat").delta,side==="after"?1:-1);
    assert.equal(evidenceTrace(report,"/map.dat").nodes.at(-1).support,"unknown");
    const physical=compare(before,after,4000,{before:3250,after:4020});
    assert.equal(physical.status,"Over budget");
    assert.equal(physical.deltaCovered,true);
    assert.equal(physical.delta,770);
    assert.equal(evidenceTrace(physical,"/map.dat").nodes.at(-1).deltaBytes,null);
  }
  const read=lookup({small:file("123"),large:file("45678")});
  const base=await analyzeBuildfile("[search=.]\n/map=small\n/guide=small",read);
  const revis=await analyzeBuildfile("[search=.]\n/map=small\n//./map=large\n/guide=small",read);
  const result=compare(base,revis);
  assert.equal(result.status,"Incomplete");
  assert.equal(result.afterTotal,3);
  assert.equal(result.duplicates.length,0);
  const proof=evidenceTrace(result,"/map");
  assert.equal(proof.nodes.find(step=>step.id==="after-file").sha256,null);
  assert.equal(proof.nodes.at(-1).deltaBytes,null);
  assert.equal(evidenceTrace(result,"/guide").nodes.at(-1).deltaBytes,0);
});

test("shipped example index matches each actual file length, SHA and buildfile text",async ()=>{
  const read=await folderReader(join(root,"examples","payloads"));
  for(const [name,saved] of Object.entries(inventory)) assert.deepEqual(await read(name),saved);
  for(const [name,saved] of Object.entries(builds)) assert.equal(saved,await readFile(join(root,"examples",name+".build"),"utf8"));
});
test("real before and after measured independently from file lengths",async ()=>{
  const [b,a]=await Promise.all([analyze(builds.r17),analyze(builds.r18)]);
  const r=compare(b,a);assert.equal(r.beforeTotal,69727);assert.equal(r.afterTotal,209006);assert.equal(r.delta,139279);
  assert.equal(r.status,"Over budget");assert.equal(r.headroom,-45166);
  assert.deepEqual(r.duplicates.map(g=>[g.bytes,g.targets.length]),[[102415,2]]);
  assert.equal(r.rows[0].after.line,10);assert.equal(r.rows[0].change,"Added");
});
test("the linked revision preserves its fallback target and removes measured duplication",async ()=>{
  const r=compare(await analyze(builds.r18),await analyze(builds["r18-linked"]));
  assert.equal(r.afterTotal,106591);assert.equal(r.delta,-102415);assert.equal(r.status,"Within budget");
  assert.equal(r.rows[0].change,"Type changed");assert.equal(r.rows[0].after.kind,"link");
  assert.equal(r.rows[0].after.source,"/usr/share/lineboard/map.pgm");assert.equal(r.duplicates.length,0);
});
test("global and one-line optional flags have separate scope",async ()=>{
  const s=await analyze("[search=.]\n[+optional] /a=miss\n/b=miss\n[+optional]\n/c=miss\n[-optional] /d=miss\n/e=miss");
  assert.deepEqual(s.entries.map(e=>e.kind),["optional","unresolved","optional","unresolved","optional"]);
  assert.deepEqual(s.issues.filter(e=>e.blocking).map(e=>e.line),[3,6]);
});
test("search order tests direct slash paths then explicit directories",async ()=>{
  const read=lookup({"sub/p":file("123"),"lib/sub/p":file("xx"),"lib/p":file("z"),"p":file("long")});
  const s=await analyzeBuildfile("[search=lib${PFS}.]\n/a=sub/p\n/b=p",read);
  assert.deepEqual(s.entries.map(x=>x.source),["sub/p","lib/p"]);assert.equal(s.covered,true);
});
test("implicit MKIFS_PATH, absolute sources and traversal are unresolved",async ()=>{
  for(const source of ["x","/private/x","../secret","C:/secret","$QNX_TARGET/bin/x"]){
    const s=await analyze("/x="+source);assert.equal(s.covered,false);assert.equal(s.entries[0].bytes,null);
  }
});
test("quoted filenames and whitespace-delimited comments preserve literal names",async ()=>{
  const s=await analyzeBuildfile('[search=.]\n"/display/a # b.pgm" = "a # b.pgm"  # selected',lookup({"a # b.pgm":file("one")}));
  assert.equal(s.entries[0].target,"/display/a # b.pgm");assert.equal(s.entries[0].bytes,3);
});
test("bootstrap and inline bodies are never scanned as ordinary entries",async ()=>{
  const s=await analyze("[virtual=aarch64le,elf] .boot = {\n # inside\n /not/a/row=one\n}\n[search=.]\nlegend.pgm");
  assert.equal(s.entries.length,2);assert.equal(s.entries[0].kind,"generated");assert.equal(s.entries[1].target,"/proc/boot/legend.pgm");
  assert.equal(s.covered,false);
});
test("ordinary inline content and external +script are deferred to mkifs",async ()=>{
  const s=await analyze("/greeting={\n hello # content\n}\n[+script] /boot-script=stops.csv");
  assert.deepEqual(s.entries.map(x=>x.kind),["generated","generated"]);assert.equal(s.covered,false);
});
test("unterminated inline text produces a blocking diagnostic",async ()=>{
  const s=await analyze("/config={\n abc");assert(s.issues.some(x=>x.text.includes("no closing brace")));
});
test("unsupported policies, include files and duplicate targets invalidate coverage",async ()=>{
  for(const text of ["[+include] more.build","[prefix=usr]\nfoo","[type=odd] /a=x","[search=.]\n/a=stops.csv\n/a=legend.pgm"]){
    const s=await analyze(text);assert.equal(s.covered,false);
  }
});
test("dirs, FIFOs, symlinks and optional missing sources add zero regular payload",async ()=>{
  const s=await analyze("[search=.]\n[type=dir] /p\n[type=fifo] /p/f\n[type=link] /p/l=/p/a\n[+optional] /a=miss");
  assert.equal(s.covered,true);assert.equal(compare(s,s).afterTotal,0);assert.equal(s.entries[2].source,"/p/a");
});
test("equal SHA-256 bytes and distinct paths qualify for a duplicate; equal sizes alone do not",async ()=>{
  const s=await analyzeBuildfile("[search=.]\n/a=a\n/b=b\n/c=c",lookup({a:file("hi"),b:file("hi"),c:file("no")}));
  assert.deepEqual(compare(s,s).duplicates[0].targets,["/a","/b"]);
});
test("same-length edited bytes, links and removals receive differentiated changes",async ()=>{
  const left=await analyzeBuildfile("[search=.]\n/a=a\n[type=link] /l=/a\n[type=dir] /d",lookup({a:file("aa")}));
  const right=await analyzeBuildfile("[search=.]\n/a=b\n[type=link] /l=/b",lookup({b:file("bb")}));
  const rows=Object.fromEntries(compare(left,right).rows.map(x=>[x.target,x.change]));assert.deepEqual(rows,{"/a":"Content changed","/d":"Removed","/l":"Retargeted"});
});
test("ELF file with usual transformation carries an explicit notice while +raw suppresses it",async ()=>{
  const s=await analyzeBuildfile("[search=.]\n/prog=elf\n[+raw] /raw=elf",lookup({elf:file("four",true)}));
  assert.equal(s.issues.length,1);assert.equal(s.issues[0].blocking,false);assert.equal(s.covered,true);
});
test("incorrect sha256 assertion blocks a healthy budget verdict",async ()=>{
  const s=await analyze("[search=.]\n[sha256=bad] /foo=stops.csv");assert.equal(compare(s,s).status,"Incomplete");
});
test("valid supported digest verifies against actual host bytes",async ()=>{
  const s=await analyze("[search=.]\n[sha256="+inventory["stops.csv"].sha+"] /foo=stops.csv");assert.equal(s.covered,true);
});
test("notices report directory-valued source copies and missing inputs",async ()=>{
  const s=await analyzeBuildfile("[search=.]\n/a=dir\n/b=missing",lookup({dir:{kind:"directory"}}));
  assert.equal(s.covered,false);assert.deepEqual(s.entries.map(x=>x.bytes),[null,null]);
});
test("hexadecimal sizes, metadata and CRLF have specific accounting",()=>{
  const s=analyzeListing("Offset  Size  Name\r\n10 20 /x\r\n30 1f /y\r\n0 10 Image-directory\r\n---- ---- Root-dirent\r\nChecksums: image=0x09");
  const r=compare(s,s);assert.equal(r.afterTotal,63);assert.equal(r.structural.after,2);assert.equal(r.delta,0);assert.equal(s.covered,true);
});
test("structural names are exact so ordinarily named startup files survive",()=>{
  const s=analyzeListing(listing("0 100 startup-console\n100 25 startup.*"));assert.equal(s.entries[0].target,"/startup-console");assert.equal(s.metadata.length,1);
});
test("listing with equal sizes only cannot claim duplicate content",()=>{
  const s=analyzeListing(listing("0 10 /a\n10 10 /b"));assert.deepEqual(compare(s,s).duplicates,[]);
});
test("incorrect listing headers, unsupported rows and repeated destinations surface",()=>{
  assert.throws(()=>analyzeListing("Size Name"),/Offset/);
  for(const x of ["0 1 /a\nunparsed","0 1 /a\n2 1 /a","0 2 link -> target","0 ffffffffffffffff /x"]) assert.equal(analyzeListing(listing(x)).covered,false);
});
test("physical image lengths override listed totals only when expressly provided",()=>{
  const s=analyzeListing(listing("10 ff /foo"));const r=compare(s,s,1000,{before:900,after:1200});
  assert.equal(r.metric,"Image file bytes");assert.equal(r.afterListed,255);assert.equal(r.delta,300);assert.equal(r.status,"Over budget");
});
test("budget settings and cross-mode inputs reject invalid values",async ()=>{
  const s=await analyze(builds.r17),t=analyzeListing(listing("0 1 /a"));
  for(const n of [0,-2,NaN,1.3,Infinity]) assert.throws(()=>compare(s,s,n));
  assert.throws(()=>compare(s,t));assert.throws(()=>compare(s,s,10,{before:2,after:3}));assert.throws(()=>compare(t,t,10,{before:-1,after:3}));
});
test("incomplete coverage withholds any budget verdict even when the subtotal is large",async ()=>{
  const s=await analyze("[search=.]\n/a=stops.csv\n/b=missing");assert.equal(compare(s,s,1).status,"Incomplete");
});
test("equal-length capture entries support a size equality claim only",()=>{
  const s=analyzeListing(listing("a 1f /same"));assert.equal(compare(s,s).rows[0].change,"Same listed size");
});
test("UTF-8 and Windows PowerShell UTF-16 byte-order marks decode correctly",()=>{
  assert.equal(decodeSource(Uint8Array.from([0xff,0xfe,65,0])),"A");
  assert.equal(decodeSource(Uint8Array.from([0xfe,0xff,0,65])),"A");
  assert.equal(decodeSource(Uint8Array.from([0xef,0xbb,0xbf,65])),"A");
  assert.throws(()=>decodeSource(Uint8Array.from([0xc0,0xc0])),/Save text inputs/);
});
test("unchanged empty files are valid measured zeroes",async ()=>{
  const s=await analyzeBuildfile("[search=.]\n/a=empty",lookup({empty:file("")}));assert.equal(s.entries[0].bytes,0);assert.equal(compare(s,s,1).status,"Within budget");
});
test("folders isolate file lookup access and print safe missing results",async ()=>{
  const temp=await mkdtemp(join(tmpdir(),"ifs-budget-"));
  try{await mkdir(join(temp,"assets"));await writeFile(join(temp,"assets","p"),"local");
    const read=await folderReader(temp);assert.equal((await read("assets/p")).bytes,5);assert.equal((await read("assets")).kind,"directory");
    assert.equal(await read("../outside"),null);assert.equal(await read("no"),null);
  }finally{await rm(temp,{recursive:true,force:true});}
});
test("CLI budget exit codes use run status for automation",()=>{
  const result=(revision,limit)=>spawnSync(process.execPath,["cli.mjs","build","examples/r17.build","examples/"+revision+".build","--root","examples/payloads","--budget",limit,"--fail-budget"],{cwd:root});
  assert.equal(result("r18","163840").status,2);assert.equal(result("r18-linked","163840").status,0);assert.equal(result("r18","0").status,1);
});
test("human byte formatting keeps exact zero and directional values",()=>{
  assert.equal(formatBytes(-1024),"−1.0 KiB");assert.equal(formatBytes(0,true),"0 B");assert.equal(formatBytes(1024,true),"+1.0 KiB");
});
test("an unresolved source never appears as a zero-byte change",async ()=>{
  const b=await analyze("[search=.]\n/a=missing"),a=await analyze("[search=.]\n/a=stops.csv");
  const r=compare(b,a);assert.equal(r.rows[0].delta,null);assert.equal(r.deltaCovered,false);assert.equal(r.status,"Within budget");
});
test("external Windows drive letters cannot become a relative search directory",async ()=>{
  const s=await analyzeBuildfile("[search=C:/data]\n/a=secret",lookup({"C/secret":file("example")}));
  assert.equal(s.entries[0].kind,"unresolved");assert.equal(s.covered,false);
});
test("trace binds seven graph nodes to the original source, file digests and exact arithmetic",async ()=>{
  const [b,a]=await Promise.all(["r17","r18"].map(n=>inspectInput("build",builds[n],n+".build",demo)));
  const trace=evidenceTrace(compare(b,a),"/usr/share/lineboard/map.pgm");
  assert.equal(trace.nodes.length,7);assert.equal(trace.edges.length,6);
  const get=id=>trace.nodes.find(n=>n.id===id);
  assert.equal(get("after-line").literal,"/usr/share/lineboard/map.pgm=map-r18.pgm");
  assert.equal(get("after-line").document.utf8Sha256,createHash("sha256").update(builds.r18).digest("hex"));
  assert.equal(get("after-file").sha256,inventory["map-r18.pgm"].sha);assert.equal(get("difference").deltaBytes,36864);
  assert.deepEqual(trace,JSON.parse(await readFile(join(root,"examples/map-trace.json"),"utf8")));
});
test("absent, linked and unmeasured evidence use distinguishable edges and nulls",async ()=>{
  const b=await inspectInput("build",builds.r17,"r17.build",demo),a=await inspectInput("build",builds["r18-linked"],"r18-linked.build",demo);
  const t=evidenceTrace(compare(b,a),"/usr/share/lineboard/fallback.pgm");
  assert.equal(t.nodes[0].support,"absent");assert.equal(t.nodes[4].kind,"link");assert.equal(t.nodes[5].bytes,0);assert.equal(t.nodes[5].sha256,null);
  const missing=await inspectInput("build","[search=.]\n/a=unknown","a.build",demo);
  const t2=evidenceTrace(compare(b,missing),"/a");assert.equal(t2.nodes.at(-1).deltaBytes,null);assert.equal(t2.edges.at(-1).support,"unknown");
});
test("missing destinations in partial inventories produce unknown rather than claimed zero",async ()=>{
  const b=await analyze("[+include] other.build"),a=await analyze("[search=.]\n/x=stops.csv");
  const t=evidenceTrace(compare(b,a),"/x");assert.equal(t.nodes[1].kind,"unknown");assert.equal(t.nodes[2].bytes,null);
  assert.equal(t.nodes[6].deltaBytes,null);assert.throws(()=>evidenceTrace(compare(b,a),"/not-present"));
  assert.equal(t.nodes[6].change,"Unverified");
  assert.equal(compare(a,b).rows.find(row=>row.target==="/x").change,"Unverified");
});
test("a missing destination in an incomplete listing cannot prove an addition or removal",async ()=>{
  const [partial,readable]=await Promise.all(["listing-partial.txt","listing-readable.txt"].map(async name=>
    inspectInput("listing",await readFile(join(root,"examples",name),"utf8"),name)));
  for(const [left,right,side] of [[partial,readable,"before"],[readable,partial,"after"]]){
    for(const images of [null,{before:300,after:325}]){
      const report=compare(left,right,500,images);
      const row=report.rows.find(r=>r.target==="/maps/legend");
      assert.equal(row.change,"Unverified");
      assert.equal(row.delta,null);
      const trace=evidenceTrace(report,row.target);
      assert.equal(trace.nodes.find(n=>n.id===side+"-target").kind,"unknown");
      assert.equal(trace.nodes.at(-1).change,"Unverified");
      assert.equal(trace.nodes.at(-1).support,"unknown");
      assert.equal(report.rows.find(r=>r.target==="/common").delta,0);
      if(images){assert.equal(report.delta,25);assert.equal(report.deltaCovered,true);}
    }
  }
});
test("a complete listing proves genuine additions and removals, including empty files",()=>{
  const base=analyzeListing(listing("0 a /common"));
  const extra=analyzeListing(listing("0 a /common\na 0 /empty"));
  for(const [left,right,change] of [[base,extra,"Added"],[extra,base,"Removed"]]){
    const diff=evidenceTrace(compare(left,right),"/empty").nodes.at(-1);
    assert.equal(diff.change,change);
    assert.equal(diff.deltaBytes,0);
    assert.equal(diff.support,"cited");
  }
});
test("listing trace cites raw hexadecimal row and stays distinct from outer image length",async ()=>{
  const [b,a]=await Promise.all([inspectInput("listing",listing("00 0a /a"),"one.txt"),inspectInput("listing",listing("10 0c /a"),"two.txt")]);
  const r=compare(b,a,5000,{before:1500,after:3000}),t=evidenceTrace(r,"/a");
  assert.equal(r.delta,1500);assert.equal(t.nodes.at(-1).deltaBytes,2);assert.equal(t.nodes[3].literal,"10 0c /a");assert.equal(t.nodes[5].sha256,null);
});
