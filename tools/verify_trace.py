"""Independently verify a saved IFS Budget trace against original documents and host bytes."""
import argparse
import hashlib
import json
import re
import shlex
import sys
from pathlib import Path, PurePosixPath


def require(condition, message):
    if not condition:
        raise ValueError(message)


def decode(path):
    data = path.read_bytes()
    return data.decode("utf-16" if data[:2] in (b"\xff\xfe",b"\xfe\xff") else "utf-8-sig")


def file_evidence(root, relative):
    require(root is not None,"A payload root is required for host bytes.")
    parts = PurePosixPath(relative).parts
    require(parts and not PurePosixPath(relative).is_absolute() and ".." not in parts
            and not re.search(r"[\\:\x00]",relative),"Host source must stay inside the given root.")
    current = root.resolve()
    for part in parts:
        current = current / part
        require(not current.is_symlink(),"Host source crosses a symbolic link.")
    require(current.resolve().is_relative_to(root.resolve()),"Source escaped the selected root.")
    if not current.is_file():
        return None
    total, digest = 0, hashlib.sha256()
    with current.open("rb") as stream:
        for chunk in iter(lambda:stream.read(65536),b""):
            total += len(chunk)
            digest.update(chunk)
    return (total,digest.hexdigest())


def build_inventory(text):
    """Independent verifier for explicit absolute target declarations in the documented subset."""
    records, scope, complete = {}, {}, True
    named = r'(?:"(?:\\.|[^"\\])*"|[^\s={}]+)'
    for number, raw in enumerate(text.splitlines(),1):
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        attrs, tail = {}, stripped
        if tail.startswith("["):
            end = tail.find("]")
            if end<0:
                complete=False
                continue
            try:
                for item in shlex.split(tail[1:end]):
                    if "=" in item:
                        key,value=item.split("=",1)
                    else:
                        key,value=item[1:],item[:1]=="+"
                    if key not in {"search","uid","gid","perms","dperms","raw","optional","type","sha256"}:
                        complete=False
                    attrs[key]=value
            except ValueError:
                complete=False
            tail=tail[end+1:].strip()
        if not tail or tail.startswith("#"):
            scope.update(attrs)
            continue
        match=re.fullmatch(rf"({named})(?:\s*=\s*({named}))?(?:\s+#.*)?",tail)
        if not match:
            complete=False
            continue
        try:
            dest=shlex.split(match[1])[0]
            source=shlex.split(match[2])[0] if match[2] is not None else dest
        except (ValueError, IndexError):
            complete=False
            continue
        if not dest.startswith("/") or any(x in dest for x in ("$","*","?","..")):
            complete=False
            continue
        parts=[part for part in dest.split("/") if part and part!="."]
        if not parts:
            complete=False
            continue
        dest="/"+"/".join(parts)
        if dest in records:
            records[dest]=None
            complete=False
            continue
        records[dest]={"line":number,"source":source,"options":{**scope,**attrs}}
    return records,complete


def resolved_source(root, record):
    source=record["source"]
    if not root or source.startswith("/") or re.search(r"[\\:$*?]",source) or ".." in PurePosixPath(source).parts:
        return None
    search=record["options"].get("search")
    # The source line keeps its spelling. The trace identifies the measured
    # file by its normalized path relative to the selected payload root.
    candidates=[str(PurePosixPath(source))] if "/" in source else []
    if search is not None:
        for directory in re.split(r"[:;]",str(search).replace("${PFS}",":")):
            if not directory or re.search(r"[\\:$*?]",directory) or directory.startswith("/") or ".." in PurePosixPath(directory).parts:
                return None
            candidates.append(str(PurePosixPath(directory)/source))
    for candidate in candidates:
        if file_evidence(root,candidate) is not None:
            return candidate
    return None


def listing_inventory(lines):
    """Read the offset, size and path columns in a plain dumpifs table."""
    found, complete, started = {}, True, False
    structural = re.compile(r"(?:\*\.boot|startup\.\*|Image-directory|Root-dirent|(?:Startup-header|Image-header)(?:\s.*)?)")
    for number, raw in enumerate(lines, 1):
        value = raw.strip()
        if not started:
            started = value.lower().split() == ["offset", "size", "name"]
            continue
        if not value or value.startswith("Checksums:"):
            continue
        columns = value.split(maxsplit=2)
        if len(columns) != 3 or not all(re.fullmatch(r"[0-9a-fA-F]+|-+", col) for col in columns[:2]):
            complete = False
            continue
        offset, size, name = columns
        if structural.fullmatch(name):
            continue
        parts = [part for part in name.split("/") if part and part != "."]
        if (not parts or ".." in parts or re.search(r"[\\$*?\x00-\x1f]|\s(?:->|=>)\s", name)
                or "-" in offset or "-" in size):
            complete = False
            continue
        path = "/" + "/".join(parts)
        if max(int(offset, 16), int(size, 16)) > 2**53-1:
            complete = False
            continue
        if path in found:
            found[path] = None
            complete = False
            continue
        found[path] = (number, int(offset, 16), int(size, 16))
    return found, started and complete and bool(found)


def verify_side(mode,target,nodes,side,document,root):
    line,entry,measurement=[nodes[side+"-"+role] for role in ("line","target","file")]
    text=decode(document)
    canonical=text.encode("utf-8")
    identity=line["document"]
    require(identity["utf8Bytes"]==len(canonical) and identity["utf8Sha256"]==hashlib.sha256(canonical).hexdigest(),
            side+" document fingerprint differs")
    require(entry["target"]==target,side+" destination differs")
    lines=text.splitlines()
    number=line["line"]
    if number is not None:
        require(isinstance(number,int) and 1<=number<=len(lines) and lines[number-1]==line["literal"],side+" cited source line differs")
    kind=entry["kind"]
    expected_support="unknown" if kind in ("unresolved","unknown","generated") else "absent" if kind=="absent" else "cited"
    require(all(node["support"]==expected_support for node in (line,entry,measurement)),side+" evidence state differs")
    if kind in ("unresolved","unknown","generated"):
        require(measurement["bytes"] is None and measurement["basis"]=="unmeasured",side+" unmeasured evidence has a value")
        return None,False
    if mode=="listing":
        rows, complete = listing_inventory(lines)
        row = rows.get(target)
        require(target not in rows or row is not None,side+" listing contains repeated declarations for this destination")
        if kind=="absent":
            require(complete, side+" incomplete listing cannot establish absence")
            require(row is None and number is None and line["literal"] is None, side+" listing contradicts the claimed absence")
            require(measurement["basis"]=="no regular payload" and measurement["bytes"]==0
                    and measurement["source"] is None and measurement["sha256"] is None, side+" absence has unexpected measurement data")
            return 0,complete
        require(row is not None and row[0]==number,side+" listing destination differs")
        _, offset, size = row
        require(kind=="listed" and measurement["basis"]=="listed entry" and measurement["sha256"] is None
                and measurement["bytes"]==size and measurement["source"]==f"offset 0x{offset:x}",side+" listing quantity differs")
        return size,True
    records,complete=build_inventory(text)
    rec=records.get(target)
    require(target not in records or rec is not None,side+" buildfile contains repeated declarations for this destination")
    if kind=="absent":
        require(number is None and rec is None and measurement["bytes"]==0,side+" claimed absence contradicts its source")
        return 0,complete
    if not rec:
        return measurement["bytes"],False
    require(rec["line"]==number,side+" destination is bound to a different line")
    if kind=="file":
        require(rec["options"].get("type","file")=="file",side+" source is not a regular file declaration")
        relative=resolved_source(root,rec)
        if relative is None:
            require(measurement["basis"]=="host file" and file_evidence(root,measurement["source"])==(measurement["bytes"],measurement["sha256"]),
                    side+" host bytes or SHA-256 differs")
            return measurement["bytes"],False
        require(measurement["source"]==relative,side+" resolved host path differs")
        require(measurement["basis"]=="host file" and file_evidence(root,relative)==(measurement["bytes"],measurement["sha256"]),side+" host bytes or SHA-256 differs")
        return measurement["bytes"],complete
    require(measurement["basis"]=="no regular payload" and measurement["bytes"]==0 and measurement["sha256"] is None,
            side+" special entry has unexpected measured data")
    if kind=="optional":
        require(rec["options"].get("optional") is True and resolved_source(root,rec) is None,side+" optional omission differs")
    else:
        require(rec["options"].get("type")==kind and measurement["source"]==rec["source"],side+" target type or link destination differs")
    return 0,complete


def verify(trace,before,after,root=None,after_root=None):
    require(trace.get("schema")=="ifs-budget-trace/v1" and trace.get("mode") in {"build","listing"},"Unknown trace format")
    nodes={n["id"]:n for n in trace["nodes"]}
    for side in ("before","after"):
        for role in ("line","target","file"):
            n=nodes[side+"-"+role]
            require(n["side"]==side and n["role"]==role,side+" graph node type differs")
    wanted={(s+"-line",s+"-target") for s in ("before","after")}
    wanted|={(s+"-target",s+"-file") for s in ("before","after")}
    wanted|={(s+"-file","difference") for s in ("before","after")}
    require(len(nodes)==len(trace["nodes"])==7 and len(trace["edges"])==6
            and {(e["from"],e["to"]) for e in trace["edges"]}==wanted,"Trace graph links differ")
    require(all(e["support"]==nodes[e["from"]]["support"] for e in trace["edges"]),"Graph link evidence state differs")
    b,b_complete=verify_side(trace["mode"],trace["target"],nodes,"before",before,root)
    a,a_complete=verify_side(trace["mode"],trace["target"],nodes,"after",after,after_root or root)
    delta=None if a is None or b is None else a-b
    result=nodes["difference"]
    require(result["role"]=="difference" and result["side"]=="both" and result["support"]==("unknown" if delta is None else "cited"),"Delta node type differs")
    require((b,a,delta)==(result["baselineBytes"],result["candidateBytes"],result["deltaBytes"]),"Saved delta arithmetic differs")
    before_kind, after_kind = nodes["before-target"]["kind"], nodes["after-target"]["kind"]
    if trace["mode"] == "listing":
        if delta is None:
            change = "Unverified"
        elif before_kind == "absent":
            change = "Added"
        elif after_kind == "absent":
            change = "Removed"
        else:
            change = "Resized" if delta else "Same listed size"
        require(result["change"] == change, "Listing change classification differs")
    elif "unknown" in (before_kind, after_kind):
        require(result["change"] == "Unverified", "Unknown destination classification differs")
    return b,a,delta,b_complete and a_complete


def main():
    arg=argparse.ArgumentParser(description=__doc__)
    arg.add_argument("trace",type=Path)
    arg.add_argument("before",type=Path)
    arg.add_argument("after",type=Path)
    arg.add_argument("--root",type=Path)
    arg.add_argument("--after-root",type=Path)
    args=arg.parse_args()
    try:
        b,a,delta,complete=verify(json.loads(decode(args.trace)),args.before,args.after,args.root,args.after_root)
    except (ValueError,KeyError,TypeError,OSError,IndexError) as exc:
        print("Verification failed:",exc,file=sys.stderr)
        return 1
    if not complete:
        print("Partial evidence. A source step is unknown or outside this independent checker's supported subset.")
        return 3
    print(f"Verified source documents, cited lines, measurements and arithmetic. {b} -> {a} bytes, delta {delta:+d} bytes.")
    return 0


if __name__=="__main__":
    sys.exit(main())
