// Both the command line and the offline browser use this module.
const encoder = new TextEncoder();
const supported = new Set(["type", "search", "optional", "raw", "script", "virtual", "uid", "gid", "perms", "dperms", "sha256"]);
const literal = /^(?:"(?:\\["\\]|[^"\\])*"|[^\s"={}]+)$/u;

export function decodeSource(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" :
    bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try { return new TextDecoder(encoding,{fatal:true}).decode(bytes); }
  catch { throw new Error("Save text inputs as UTF-8 or as UTF-16 with a byte-order mark."); }
}

function unquote(value) {
  return value.startsWith('"') ? value.slice(1, -1).replace(/\\(["\\])/gu, "$1") : value;
}

function attributes(source) {
  const result = Object.create(null);
  const parts = source.match(/(?:[^\s"']|"(?:\\.|[^"])*")+/gu) || [];
  for (const part of parts) {
    const setting = /^([a-z_][a-z_0-9]*)=(.*)$/iu.exec(part);
    const flag = /^([+-])([a-z_][a-z_0-9]*)$/iu.exec(part);
    if (setting) result[setting[1]] = unquote(setting[2]);
    else if (flag) result[flag[2]] = flag[1] === "+";
    else result[`?${part}`] = true;
  }
  return result;
}

function withoutComment(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\" && quoted) { i++; continue; }
    if (line[i] === '"') quoted = !quoted;
    if (!quoted && line[i] === "#" && (i === 0 || /\s/u.test(line[i-1]))) return line.slice(0, i).trim();
  }
  return line.trim();
}

function splitSpec(spec) {
  let quoted = false;
  for (let i = 0; i < spec.length; i++) {
    if (spec[i] === "\\" && quoted) { i++; continue; }
    if (spec[i] === '"') quoted = !quoted;
    if (spec[i] === "=" && !quoted) return [spec.slice(0, i).trim(), spec.slice(i+1).trim()];
  }
  return [spec, null];
}

function safeRelative(path) {
  if (!path || /[\\:$*?\x00-\x1f]/u.test(path) || path.startsWith("/") || path.split("/").includes("..")) return null;
  return path.split("/").filter(part => part && part !== ".").join("/");
}

function destination(value, bootable) {
  if (!value || /[\\$*?\x00-\x1f]/u.test(value) || value.split("/").includes("..")) return null;
  const local = value.split("/").filter(part => part && part !== ".").join("/");
  if (!local) return null;
  return value.startsWith("/") || !bootable ? `/${local}` : `/proc/boot/${local}`;
}

function empty(mode) {
  return {mode, entries: [], issues: [], metadata: [], covered: true};
}

function issue(snapshot, line, text, blocking = true) {
  snapshot.issues.push({line, text, blocking});
  if (blocking) snapshot.covered = false;
}

function add(snapshot, seen, item) {
  const previous = seen.get(item.target);
  if (previous) {
    const lines = previous.conflictingLines ?? [previous.line];
    lines.push(item.line);
    Object.assign(previous, {kind:"unresolved", source:null, sha:null, bytes:null, conflictingLines:lines,
      note:`Conflicting declarations for this destination on lines ${lines.join(", ")}.`});
    issue(snapshot, item.line, `Repeated destination ${item.target}; its final contents are ambiguous.`);
    return;
  }
  seen.set(item.target, item);
  snapshot.entries.push(item);
}

function searchCandidates(source, search) {
  if (safeRelative(source) === null) return [null];
  const paths = [];
  if (source.includes("/")) paths.push(safeRelative(source));
  if (search === undefined) paths.push(null); // The host's MKIFS_PATH was not supplied.
  else {
    const expanded = String(search).replaceAll("${PFS}", ":");
    if (/(?:^|[;:])[a-z]:[/\\]/iu.test(expanded)) return [...paths,null];
    for (const dir of expanded.split(/[:;]/u)) {
      const normalized = safeRelative(dir);
      paths.push(normalized === null ? null : safeRelative([normalized, source].filter(Boolean).join("/")));
    }
  }
  return [...new Set(paths)];
}

async function hostEntry(snapshot, base, state, resolver) {
  let found = null;
  for (const path of searchCandidates(base.source, state.search)) {
    if (path === null) {
      issue(snapshot, base.line, `Cannot resolve ${base.source} against this folder and explicit search paths.`);
      return {...base, kind: "unresolved", note: "Unavailable search path"};
    }
    const file = await resolver(path);
    if (file) { found = {...file, path}; break; }
  }
  if (!found) {
    const optional = state.optional === true;
    issue(snapshot, base.line, `${optional ? "Optional" : "Required"} host file missing: ${base.source}.`, !optional);
    return {...base, kind: optional ? "optional" : "unresolved", note: optional ? "Optional source missing" : "Required source missing"};
  }
  if (found.kind !== "file") {
    issue(snapshot, base.line, `${base.source} is a ${found.kind}; recursive or external source handling requires mkifs.`);
    return {...base, kind: "unresolved", note: `Source is a ${found.kind}`};
  }
  if (state.sha256 !== undefined && (typeof state.sha256 !== "string" || state.sha256.toLowerCase() !== found.sha)) {
    issue(snapshot, base.line, `Declared SHA-256 does not match the selected source for ${base.target}.`);
  }
  if (found.elf && state.raw !== true) {
    issue(snapshot, base.line, `mkifs can transform ELF input at ${base.target}. Its host bytes remain visible.`, false);
  }
  return {...base, kind:"file", bytes:found.bytes, sha:found.sha, source:found.path,
    note:found.elf && state.raw !== true ? "ELF input; mkifs may transform it" : "Measured host file"};
}

/** Inspect a deliberate subset of mkifs syntax. Unknown semantics are reported with their line. */
export async function analyzeBuildfile(text, resolver) {
  if (encoder.encode(text).length > 4 * 1024 * 1024) throw new Error("Buildfile exceeds the 4 MiB review limit.");
  const lines = text.replace(/^\uFEFF/u, "").split(/\r\n|\n|\r/u);
  const snapshot = empty("build");
  const seen = new Map();
  let defaults = {};
  const bootable = lines.some(line => /^\s*\[[^\]]*\bvirtual=/u.test(withoutComment(line)));
  for (let i = 0; i < lines.length; i++) {
    const line = i+1;
    const sourceLine = lines[i];
    const original = withoutComment(lines[i]);
    if (!original) continue;
    let spec = original;
    let local = {};
    if (spec.startsWith("[")) {
      const end = spec.indexOf("]");
      if (end < 0) { issue(snapshot, line, "Unclosed attribute list."); continue; }
      local = attributes(spec.slice(1, end));
      spec = spec.slice(end+1).trim();
    }
    const state = {...defaults, ...local};
    const unknown = Object.keys(state).filter(key => !supported.has(key));
    if (!spec) {
      defaults = state;
      if (unknown.length) issue(snapshot, line, `Unmodeled attribute scope: ${unknown.join(", ")}.`);
      continue;
    }
    const [left, right] = splitSpec(spec);
    const inline = right === "{";
    if (inline) {
      while (++i < lines.length && !/^\s*\}\s*$/u.test(lines[i])) { /* Body belongs to mkifs. */ }
      if (i === lines.length) issue(snapshot, line, "Inline body has no closing brace.");
    }
    if (!literal.test(left) || (right !== null && !inline && !literal.test(right))) {
      issue(snapshot, line, "Unrecognized file specification. Use an explicit, quoted target and source where needed.");
      continue;
    }
    const name = unquote(left);
    const source = right === null ? name : unquote(right);
    if (right === null && name.includes("/") && state.type !== "dir" && state.type !== "fifo") {
      issue(snapshot, line, "Single path with a directory component needs an explicit target=source mapping for this review.");
      continue;
    }
    const target = destination(name, bootable);
    if (!target) { issue(snapshot, line, "Target path requires mkifs variable or path interpretation."); continue; }
    const base = {target, line, source, sourceLine, bytes:null, sha:null};
    let item;
    if (unknown.length) {
      issue(snapshot, line, `Entry uses unmodeled attributes: ${unknown.join(", ")}.`);
      item = {...base, kind:"unresolved", note:"Unmodeled buildfile attributes"};
    } else if (inline || state.script === true || state.virtual) {
      issue(snapshot, line, "Inline, bootstrap or startup-script data requires mkifs to determine its emitted bytes.");
      item = {...base, source:inline ? "Inline buildfile body" : source, kind:"generated", note:"Generated by mkifs"};
    } else if (state.type === "link" && right !== null) {
      item = {...base, kind:"link", note:"Symbolic link; no regular-file payload counted"};
    } else if (state.type === "dir" || state.type === "fifo") {
      item = {...base, kind:state.type, note:state.type === "dir" ? "Directory entry" : "Named pipe entry"};
    } else if (state.type && state.type !== "file") {
      issue(snapshot, line, `Unsupported entry type: ${state.type}.`);
      item = {...base, kind:"unresolved", note:"Unrecognized entry type"};
    } else item = await hostEntry(snapshot, base, state, resolver);
    add(snapshot, seen, item);
  }
  if (!snapshot.entries.length) issue(snapshot, 1, "No destinations could be reviewed.");
  return snapshot;
}

const structural = /^(?:\*\.boot|startup\.\*|Image-directory|Root-dirent|(?:Startup-header|Image-header)(?:\s.*)?)$/u;

/** Parse the default human-readable dumpifs listing. Its offset and size columns are hexadecimal. */
export function analyzeListing(text) {
  if (encoder.encode(text).length > 16*1024*1024) throw new Error("Listing exceeds the 16 MiB review limit.");
  const snapshot = empty("listing");
  const seen = new Map();
  const lines = text.replace(/^\uFEFF/u, "").split(/\r\n|\n|\r/u);
  let header = false;
  for (const [index, value] of lines.entries()) {
    const raw = value.trim();
    if (!raw) continue;
    if (!header) { if (/^Offset\s+Size\s+Name$/iu.test(raw)) header = true; continue; }
    if (/^Checksums:/u.test(raw)) continue;
    const fields = /^([\da-f]+|-+)\s+([\da-f]+|-+)\s+(.+)$/iu.exec(raw);
    if (!fields) { issue(snapshot, index+1, "Unrecognized listing row."); continue; }
    const [, offsetText, sizeText, name] = fields;
    const bytes = Number.parseInt(sizeText, 16), offset = Number.parseInt(offsetText, 16);
    if (structural.test(name)) { snapshot.metadata.push({name, bytes:Number.isSafeInteger(bytes) ? bytes : null, line:index+1}); continue; }
    const target = destination(name, false);
    if (!target || /\s(?:->|=>)\s/u.test(name) || !Number.isSafeInteger(bytes) || !Number.isSafeInteger(offset)) {
      issue(snapshot, index+1, "Listing entry has an unsupported name, offset or size.");
      continue;
    }
    add(snapshot, seen, {target, kind:"listed", source:`offset 0x${offset.toString(16)}`, sourceLine:value, bytes, sha:null, line:index+1, note:"Size from hexadecimal listing column"});
  }
  if (!header) throw new Error("Expected the default dumpifs table headed Offset, Size, Name.");
  if (!snapshot.entries.length) issue(snapshot, 1, "No named entries could be measured.");
  return snapshot;
}

/** Bind an input's decoded text to a standard, reproducible SHA-256 identity. */
export async function inspectInput(mode,text,name,resolve) {
  const snapshot = mode === "build" ? await analyzeBuildfile(text,resolve) : analyzeListing(text);
  if (!globalThis.crypto?.subtle) throw new Error("Document fingerprints require HTTPS or localhost in a browser.");
  const canonical = encoder.encode(text.replace(/^\uFEFF/u,""));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",canonical));
  snapshot.document = {name, utf8Bytes:canonical.length, utf8Sha256:Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("")};
  return snapshot;
}

function change(left, right) {
  if (left?.conflictingLines || right?.conflictingLines) return "Unverified";
  if (!left) return "Added";
  if (!right) return "Removed";
  if (left.kind !== right.kind) return "Type changed";
  if (left.bytes !== right.bytes) return "Resized";
  if (right.kind === "listed") return "Same listed size";
  if (["unresolved","generated"].includes(right.kind)) return "Unverified";
  if (left.sha && right.sha && left.sha !== right.sha) return "Content changed";
  if (left.kind === "link" && left.source !== right.source) return "Retargeted";
  if (left.kind === "file" && left.source !== right.source) return "Source changed";
  return "Unchanged";
}

export function changed(row) {
  return row.change !== "Unchanged" && row.change !== "Same listed size";
}

function measured(snapshot) {
  const total = snapshot.entries.reduce((sum, row) => sum + (row.bytes ?? 0), 0);
  if (!Number.isSafeInteger(total)) throw new Error("Total size exceeds the safe integer range.");
  return total;
}

function copies(snapshot) {
  const groups = new Map();
  for (const entry of snapshot.entries) {
    if (!entry.sha || !entry.bytes) continue;
    const key = `${entry.bytes}:${entry.sha}`;
    const list = groups.get(key) || [];
    list.push(entry);
    groups.set(key,list);
  }
  return [...groups.values()].filter(list => list.length > 1).map(list => ({
    sha:list[0].sha, bytes:list[0].bytes, repeatedBytes:list[0].bytes*(list.length-1), targets:list.map(x=>x.target),
  })).sort((a,b)=>b.repeatedBytes-a.repeatedBytes);
}

export function compare(before, after, budget = 163840, images = null) {
  if (before.mode !== after.mode) throw new Error("Use two artifacts of the same type.");
  if (!Number.isSafeInteger(budget) || budget < 1) throw new Error("Budget must be a positive whole number of bytes.");
  if (images && (before.mode !== "listing" || ![images.before,images.after].every(n=>Number.isSafeInteger(n)&&n>=0))) throw new Error("Choose both matching image files to compare image lengths.");
  const previous = new Map(before.entries.map(x=>[x.target,x]));
  const next = new Map(after.entries.map(x=>[x.target,x]));
  const targets = new Set([...previous.keys(),...next.keys()]);
  const rows = [...targets].map(target => {
    const left = previous.get(target) ?? null, right = next.get(target) ?? null;
    // An unreadable row can hide a destination. Only a complete inventory
    // establishes its absence, even when whole image lengths are supplied.
    const unknownPresence = (!left && !before.covered) || (!right && !after.covered);
    const unresolved = unknownPresence || [left,right].some(entry=>entry && ["generated","unresolved"].includes(entry.kind));
    return {target, before:left, after:right, change:unknownPresence ? "Unverified" : change(left,right),
      delta:unresolved ? null : (right?.bytes ?? 0)-(left?.bytes ?? 0)};
  }).sort((a,b)=>Math.abs(b.delta ?? 0)-Math.abs(a.delta ?? 0) || a.target.localeCompare(b.target,"en"));
  const beforeListed = measured(before), afterListed = measured(after);
  const left = images?.before ?? beforeListed, right = images?.after ?? afterListed;
  const completeness = !!images || after.covered;
  const status = !completeness ? "Incomplete" : right > budget ? "Over budget" : "Within budget";
  return {mode:before.mode, metric:images ? "Image file bytes" : before.mode === "build" ? "Host payload bytes" : "Listed entry bytes",
    beforeTotal:left, afterTotal:right, beforeListed, afterListed, delta:right-left, deltaCovered:!!images || (before.covered && after.covered), budget, status, headroom:budget-right,
    beforeCovered:before.covered, afterCovered:after.covered, documents:{before:before.document??null,after:after.document??null}, issues:{before:before.issues,after:after.issues},
    structural:{before:before.metadata.length,after:after.metadata.length}, duplicates:copies(after), rows};
}

/** The browser highlights these exact directed edges. The saved record contains the same cited facts. */
export function evidenceTrace(report,target) {
  const row=report.rows.find(item=>item.target===target);
  if(!row) throw new Error("Select a destination that exists in this comparison.");
  const nodes=[], edges=[];
  const values={};
  for(const side of ["before","after"]) {
    const entry=row[side], covered=side==="before"?report.beforeCovered:report.afterCovered;
    const kind=entry?.kind??(covered?"absent":"unknown");
    const uncertain=["generated","unresolved","unknown"].includes(kind);
    const bytes=uncertain?null:entry?.bytes??0;
    const basis=kind==="file"?"host file":kind==="listed"?"listed entry":uncertain?"unmeasured":"no regular payload";
    const support=uncertain?"unknown":kind==="absent"?"absent":"cited";
    values[side]=bytes;
    nodes.push(
      {id:side+"-line",side,role:"line",support,document:report.documents[side],line:entry?.line??null,literal:entry?.sourceLine??null},
      {id:side+"-target",side,role:"target",support,target,kind,reason:entry?.note??(covered?"Absent from this reviewed inventory":"Incomplete inventory; presence unknown")},
      {id:side+"-file",side,role:"file",support,basis,bytes,source:entry?.source??null,sha256:entry?.sha??null}
    );
    edges.push({from:side+"-line",to:side+"-target",support},{from:side+"-target",to:side+"-file",support},{from:side+"-file",to:"difference",support});
  }
  const delta=values.before===null||values.after===null?null:values.after-values.before;
  nodes.push({id:"difference",side:"both",role:"difference",support:delta===null?"unknown":"cited",
    baselineBytes:values.before,candidateBytes:values.after,deltaBytes:delta,change:row.change,
    basis:report.mode==="build"?"regular host payload per destination":"named entry size in the listing"});
  return {schema:"ifs-budget-trace/v1",mode:report.mode,target,nodes,edges};
}

export function formatBytes(n, signed=false) {
  const absolute = Math.abs(n);
  const value = absolute < 1024 ? `${absolute} B` : absolute < 1048576 ? `${(absolute/1024).toFixed(1)} KiB` : `${(absolute/1048576).toFixed(2)} MiB`;
  return (n<0 ? "−" : signed && n>0 ? "+" : "") + value;
}
