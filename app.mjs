import { changed, compare, decodeSource, evidenceTrace, formatBytes, inspectInput } from "./engine.mjs";
import { builds, inventory } from "./examples/demo.mjs";
import { graphView } from "./trace-view.mjs";

const $ = id => document.getElementById(id);
const state = {before:null, after:null, report:null, images:null, budget:163840, example:true,
  revision:"r18", beforeLabel:"R17", afterLabel:"R18", project:"Lineboard passenger display", selected:null, format:"build"};
let request = 0;
const graph=graphView($("graph"),$("graph-nodes"),$("trace-links"),$("active-fact"),$("detail"));

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function say(text) { $("announce").textContent = text; }

async function example(revision) {
  const id=++request;
  const resolve = async path => Object.hasOwn(inventory,path) ? inventory[path] : null;
  const [before,after]=await Promise.all([inspectInput("build",builds.r17,"r17.build",resolve),inspectInput("build",builds[revision],revision+".build",resolve)]);
  if(id!==request) return;
  Object.assign(state,{before,after,images:null,example:true,revision,beforeLabel:"R17",afterLabel:revision==="r18"?"R18":"R18.1",
    project:"Lineboard passenger display", selected:null});
  $("filter").value="changed";
  render();
  say(`${state.afterLabel} example. ${state.report.status}.`);
}

function render() {
  const r = state.report = compare(state.before,state.after,state.budget,state.images);
  $("case-kind").textContent=state.example?"Built-in example":"Local comparison";
  $("project").textContent=state.project;
  $("revisions").hidden=!state.example;
  $("candidate").setAttribute("aria-pressed",String(state.revision==="r18"));
  $("linked").setAttribute("aria-pressed",String(state.revision==="r18-linked"));
  $("amount").textContent=formatBytes(r.afterTotal);
  $("metric").textContent=r.metric+(r.deltaCovered?"":" · partial inputs");
  $("status").textContent=r.status;
  $("status").classList.toggle("warm",r.status!=="Within budget");
  $("name-before").textContent=state.example?state.beforeLabel:"Baseline";
  $("name-after").textContent=state.example?state.afterLabel:"Candidate";
  $("value-before").textContent=formatBytes(r.beforeTotal);
  $("value-after").textContent=formatBytes(r.afterTotal);
  const max = Math.max(r.beforeTotal,r.afterTotal,r.budget)*1.04;
  $("bar-before").style.width=(r.beforeTotal/max*100)+"%";
  $("bar-after").style.width=(r.afterTotal/max*100)+"%";
  for(const mark of document.querySelectorAll(".threshold")) mark.style.left=(r.budget/max*100)+"%";
  $("edit-budget").textContent=formatBytes(r.budget);
  $("headroom").textContent=r.status==="Incomplete" ? "Coverage incomplete" : r.headroom < 0 ? `${formatBytes(-r.headroom)} over` : `${formatBytes(r.headroom)} available`;
  const group=r.duplicates[0];
  if(group){
    $("finger-title").textContent=`${formatBytes(group.repeatedBytes)} repeated`;
    $("finger-desc").textContent=`${group.targets.length} destinations reference byte-identical files. Compare their paths before replacing a copy.`;
    $("finger-hash").textContent="SHA-256  "+group.sha.slice(0,16)+"…";
    $("inspect").textContent="Inspect matched paths →";
  }else{
    $("finger-title").textContent=r.mode==="listing"?"Size evidence only":"No repeated payloads";
    $("finger-desc").textContent=r.mode==="listing"?"Default dumpifs output provides entry sizes and offsets. Equal sizes alone cannot identify matching content.":"Every measured, nonempty candidate file has a distinct SHA-256 digest.";
    $("finger-hash").textContent=r.mode==="listing"?`${r.structural.after} structural rows separated`:
      `${state.after.entries.filter(entry=>entry.sha).length} measured input files`;
    $("inspect").textContent="Inspect destinations →";
  }
  const count=r.issues.before.length+r.issues.after.length;
  $("diagnostic-title").textContent=`Measurement notes · ${count} ${count===1?"notice":"notices"}`;
  const notes = [node("p",r.metric==="Host payload bytes"?"The budget covers regular host inputs, counted per destination. Image metadata, alignment and compression depend on mkifs.":r.metric==="Image file bytes"?"The budget uses the two image files’ on-disk lengths. Entry rows use the accompanying listings. Pair the correct files for each revision.":"The budget covers named entry sizes from dumpifs. Header rows and padding are separate from that sum.")];
  for(const [side,items] of Object.entries(r.issues)){
    for(const item of items) notes.push(node("p",`${side==="before"?state.beforeLabel:state.afterLabel} · line ${item.line} · ${item.text}`));
  }
  $("notices").replaceChildren(...notes);
  renderRows();
}

function renderRows() {
  const filter=$("filter").value, report=state.report;
  const repeated=new Set(report.duplicates.flatMap(group=>group.targets));
  const rows=report.rows.filter(row=>filter==="all" || (filter==="copies"?repeated.has(row.target):changed(row)));
  if(!rows.some(row=>row.target===state.selected)) {
    state.selected=rows.find(row=>row.before?.bytes!=null && row.after?.bytes!=null && row.delta)?.target??rows[0]?.target??null;
  }
  const controls=rows.map(row=>{
    const button=node("button",undefined,"dest-row");
    button.type="button";button.dataset.target=row.target;
    button.setAttribute("aria-pressed",String(row.target===state.selected));
    const names=node("span");names.append(node("strong",row.target.split("/").at(-1)),node("small",row.target));
    const displayDelta=row.delta===null?"Unmeasured":formatBytes(row.delta,true);
    const values=node("span",displayDelta,"delta");
    values.classList.add(row.delta>0?"plus":row.delta<0?"minus":"zero");
    button.append(names,values);
    button.setAttribute("aria-label",`${row.target}, ${row.change}, ${displayDelta}`);
    button.setAttribute("aria-controls","graph");
    button.addEventListener("click",()=>{
      state.selected=row.target;
      for(const control of $("rows").children) control.setAttribute("aria-pressed",String(control.dataset.target===row.target));
      renderDetail(row);say(`Evidence selected for ${row.target}.`);
    });
    return button;
  });
  $("rows").replaceChildren(...(controls.length?controls:[node("p","No destinations match this filter.","empty-row")]));
  renderDetail(rows.find(row=>row.target===state.selected));
}

function renderDetail(row) {
  state.trace=row?evidenceTrace(state.report,row.target):null;
  $("evidence-title").textContent=row?row.target.split("/").at(-1):"Select a destination";
  $("trace-path").textContent=row?row.target:"Choose All entries to inspect destinations with equal sizes.";
  $("save-trace").disabled=!row;$("text-trace").hidden=!row;
  graph.show(state.trace);
}

function browserReader(fileList) {
  const entries=new Map(),dirs=new Set(),cache=new Map();
  for(const file of fileList){
    const parts=(file.webkitRelativePath||file.name).split("/");
    if(parts.length>1) parts.shift();
    const path=parts.join("/");
    if(entries.has(path)) throw new Error("The source folder has repeated relative paths.");
    entries.set(path,file);
    for(let i=1;i<parts.length;i++) dirs.add(parts.slice(0,i).join("/"));
  }
  return async path=>{
    if(dirs.has(path)) return {kind:"directory"};
    const file=entries.get(path);if(!file) return null;
    if(!cache.has(path)) cache.set(path,(async()=>{
      if(file.size>256*1024*1024) throw new Error("A referenced file exceeds the browser’s 256 MiB per-file limit. Use the command line for this comparison.");
      const data=await file.arrayBuffer(),bytes=new Uint8Array(data);
      if(!globalThis.crypto?.subtle) throw new Error("SHA-256 needs HTTPS or localhost. Use the local server command in the codelab.");
      const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",data));
      return {kind:"file",bytes:bytes.length,sha:Array.from(digest,b=>b.toString(16).padStart(2,"0")).join(""),elf:bytes[0]===127&&bytes[1]===69&&bytes[2]===76&&bytes[3]===70};
    })());
    return cache.get(path);
  };
}

function mode(value) {
  state.format=value;
  const build=value==="build";
  $("build-mode").setAttribute("aria-pressed",String(build));
  $("listing-mode").setAttribute("aria-pressed",String(!build));
  $("label-b").textContent=build?"Baseline buildfile":"Baseline listing";
  $("label-a").textContent=build?"Candidate buildfile":"Candidate listing";
  $("source-inputs").hidden=!build;$("image-inputs").hidden=build;
  $("file-error").textContent="";
}

$("candidate").addEventListener("click",()=>example("r18"));
$("linked").addEventListener("click",()=>example("r18-linked"));
$("filter").addEventListener("change",renderRows);
$("inspect").addEventListener("click",()=>{
  $("filter").value=state.report.duplicates.length?"copies":"all";renderRows();
  $("workspace").scrollIntoView({block:"nearest"});$("rows").querySelector("button")?.focus({preventScroll:true});
});
$("open-inputs").addEventListener("click",()=>{$("import-budget").value=String(state.budget/1024);$("input-dialog").showModal();});
$("build-mode").addEventListener("click",()=>mode("build"));
$("listing-mode").addEventListener("click",()=>mode("listing"));
$("reset").addEventListener("click",()=>{$("input-dialog").close();state.budget=163840;example("r18");});
$("input-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const epoch=++request,format=state.format;
  $("file-error").textContent="";$("load").disabled=true;$("load").textContent="Reading files…";
  try{
    const left=$("before-file").files[0],right=$("after-file").files[0];
    const maxText=(format==="build"?4:16)*1024*1024;
    if(left.size>maxText||right.size>maxText) throw new Error("One text input exceeds the review limit.");
    const texts=(await Promise.all([left.arrayBuffer(),right.arrayBuffer()])).map(decodeSource);
    let before,after,images=null;
    if(format==="build"){
      const reader=browserReader($("folder").files),other=$("other-folder").files.length?browserReader($("other-folder").files):reader;
      [before,after]=await Promise.all([inspectInput("build",texts[0],left.name,reader),inspectInput("build",texts[1],right.name,other)]);
    }else{
      [before,after]=await Promise.all([inspectInput("listing",texts[0],left.name),inspectInput("listing",texts[1],right.name)]);
      const b=$("before-image").files[0],a=$("after-image").files[0];
      if(!!a!==!!b) throw new Error("Select both matching image files or leave both empty.");
      if(a&&b) images={before:b.size,after:a.size};
    }
    const budget=Number($("import-budget").value)*1024;
    compare(before,after,budget,images);
    if(epoch!==request)return;
    Object.assign(state,{before,after,images,budget,example:false,revision:"",beforeLabel:left.name,afterLabel:right.name,
      project:`${left.name} → ${right.name}`,selected:null});
    $("filter").value="changed";render();$("input-dialog").close();say("Local comparison ready.");
  }catch(error){$("file-error").textContent=error.message;}
  finally{$("load").disabled=false;$("load").textContent="Compare local files →";}
});
$("edit-budget").addEventListener("click",()=>{$("budget-input").value=String(state.budget/1024);$("budget-copy").textContent=`This limit applies to ${state.report.metric.toLowerCase()}.`;$("budget-dialog").showModal();});
$("budget-form").addEventListener("submit",event=>{event.preventDefault();const n=Number($("budget-input").value)*1024;if(!Number.isSafeInteger(n)||n<1)return;state.budget=n;render();$("budget-dialog").close();say(`Budget updated. ${state.report.status}.`);});
function save(value,name){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const a=node("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$("export").addEventListener("click",()=>{save(state.report,"ifs-budget-report.json");say("Report exported.");});
$("save-trace").addEventListener("click",()=>{if(state.trace){const name=state.trace.target.split("/").at(-1).replace(/[^a-z0-9._-]/giu,"_");save(state.trace,`ifs-trace-${name}.json`);say("Evidence trace saved.");}});
example("r18");
