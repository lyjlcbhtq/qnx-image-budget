import { readFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import { basename } from "node:path";
import { changed, compare, decodeSource, evidenceTrace, formatBytes, inspectInput } from "./engine.mjs";
import { folderReader } from "./host.mjs";

const usage = `IFS Budget
  node cli.mjs build BEFORE.build AFTER.build --root PAYLOAD_FOLDER [--after-root OTHER_FOLDER]
  node cli.mjs listing BEFORE.txt AFTER.txt [--before-image BEFORE.ifs --after-image AFTER.ifs]
  Both modes accept --budget BYTES, --json, --trace /target/path, and --fail-budget.
  Exit codes with --fail-budget: 0 within budget, 2 over budget, 3 incomplete. Input errors use 1.`;

async function main() {
  const {values,positionals} = parseArgs({allowPositionals:true,options:{
    root:{type:"string"}, "after-root":{type:"string"}, budget:{type:"string",default:"163840"},
    "before-image":{type:"string"}, "after-image":{type:"string"}, json:{type:"boolean"},
    "fail-budget":{type:"boolean"}, trace:{type:"string"}, help:{type:"boolean"},
  }});
  if (values.help) { console.log(usage); return; }
  if (positionals.length !== 3 || !["build","listing"].includes(positionals[0])) throw new Error(usage);
  const [mode,basePath,nextPath] = positionals;
  const texts = (await Promise.all([readFile(basePath),readFile(nextPath)])).map(decodeSource);
  let images = null, before, after;
  if (mode === "build") {
    if (!values.root || values["before-image"] || values["after-image"]) throw new Error("Build mode needs --root and accepts no image files.");
    const root = await folderReader(values.root);
    const other = values["after-root"] ? await folderReader(values["after-root"]) : root;
    [before,after] = await Promise.all([inspectInput("build",texts[0],basename(basePath),root),inspectInput("build",texts[1],basename(nextPath),other)]);
  } else {
    if (values.root || values["after-root"]) throw new Error("Payload root is for buildfile mode.");
    [before,after] = await Promise.all([inspectInput("listing",texts[0],basename(basePath)),inspectInput("listing",texts[1],basename(nextPath))]);
    if (!!values["before-image"] !== !!values["after-image"]) throw new Error("Supply both image files.");
    if (values["before-image"]) {
      const files = await Promise.all([stat(values["before-image"]),stat(values["after-image"])]);
      if (files.some(file=>!file.isFile())) throw new Error("Each image must be a regular file.");
      images = {before:files[0].size, after:files[1].size};
    }
  }
  const report = compare(before,after,Number(values.budget),images);
  if (values.trace) console.log(JSON.stringify(evidenceTrace(report,values.trace),null,2));
  else if (values.json) console.log(JSON.stringify(report,null,2));
  else {
    console.log(`${report.status}   ${report.metric}\nBefore ${report.beforeTotal} B   After ${report.afterTotal} B   ${report.deltaCovered?"Change":"Partial change"} ${formatBytes(report.delta,true)}   Budget ${report.budget} B`);
    for (const row of report.rows.filter(changed)) console.log(`${(row.delta===null?"Unmeasured":formatBytes(row.delta,true)).padStart(12)}  ${row.change.padEnd(15)}  ${row.target}`);
    for (const group of report.duplicates) console.log(`Identical inputs: ${group.targets.join(", ")}  (${group.repeatedBytes} repeated B)`);
    for (const [side,items] of Object.entries(report.issues)) for (const item of items) console.log(`${side} line ${item.line}: ${item.text}`);
  }
  if (values["fail-budget"]) process.exitCode = report.status==="Over budget" ? 2 : report.status==="Incomplete" ? 3 : 0;
}

main().catch(error=>{ console.error(error.message); process.exitCode=1; });
