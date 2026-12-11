import { formatBytes } from "./engine.mjs";

const sideName={before:"Baseline",after:"Candidate",both:"Comparison"};
const unit = value => value === null ? "Unmeasured" : `${value.toLocaleString("en-US")} B`;
const short = path => path?.split("/").at(-1) || "No host file";
const phrase = text => text.charAt(0).toUpperCase()+text.slice(1);

export function describeStep(step,mode) {
  const side = sideName[step.side];
  if(step.role==="line") {
    const label=mode==="build"?"Buildfile line":"Listing row";
    return {tag:`${side} · source`,title:step.line?`Line ${step.line}`:"No cited line",sub:step.document?.name??label,
      heading:`${side} ${label.toLowerCase()}`,description:step.line?`${step.document?.name??label}, line ${step.line}`:"This inventory has no source line for this destination.",
      code:step.literal??"",identity:step.document?.utf8Sha256??null};
  }
  if(step.role==="target") return {tag:`${side} · target`,title:short(step.target),sub:phrase(step.kind),heading:`${side} destination`,
    description:step.reason,code:step.target};
  if(step.role==="file") {
    const location=step.basis==="host file"?short(step.source):step.basis==="listed entry"?step.source:step.basis==="unmeasured"?"Unmeasured":"No regular file";
    return {tag:`${side} · measure`,title:location,sub:unit(step.bytes),heading:`${side} measurement`,
      description:step.basis==="host file"?`${unit(step.bytes)} read from ${step.source}. SHA-256 identifies the measured contents.`:
        step.basis==="listed entry"?`${unit(step.bytes)} in the hexadecimal listing. Content hashes are unavailable in this format.`:
        step.bytes===null?"This step has no measured size. The trace retains that uncertainty.":`Zero regular payload bytes. ${step.source??"No source file is listed."}`,
      code:step.sha256?`SHA-256  ${step.sha256}`:step.source??""};
  }
  return {tag:"Compared · delta", title:step.deltaBytes===null?"Unmeasured":formatBytes(step.deltaBytes,true),sub:step.change,heading:"Change across revisions",
    description:step.basis,code:step.deltaBytes===null?"At least one revision has no verified byte value.":`${unit(step.candidateBytes)} − ${unit(step.baselineBytes)} = ${step.deltaBytes>0?"+":""}${unit(step.deltaBytes)}`};
}

const svgNS="http://www.w3.org/2000/svg";
const element=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
const svg=(tag,attrs)=>{const el=document.createElementNS(svgNS,tag);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);return el;};

export function graphView(graph,nodesBox,linesBox,inspector,alternative) {
  let trace=null, active="difference", highlighted=new Set(), frame=0;
  const buttons=new Map();
  function connect(){
    if(!trace || !graph.offsetWidth) return;
    const vertical=graph.clientWidth<575;
    graph.classList.toggle("vertical",vertical);
    const area=graph.getBoundingClientRect();
    linesBox.setAttribute("viewBox",`0 0 ${area.width} ${area.height}`);
    linesBox.replaceChildren();
    const defs=svg("defs",{});
    for(const [id,color] of [["on","#4c7449"],["off","#9bac97"]]){
      const marker=svg("marker",{id:"arrow-"+id,viewBox:"0 0 6 6",refX:5,refY:3,markerWidth:5,markerHeight:5,orient:"auto"});
      marker.append(svg("path",{d:"M0,0 L6,3 L0,6 z",fill:color}));defs.append(marker);
    }
    linesBox.append(defs);
    for(const edge of trace.edges){
      const a=buttons.get(edge.from).getBoundingClientRect(),b=buttons.get(edge.to).getBoundingClientRect();
      const x1=(vertical?a.x+a.width/2:a.right)-area.x,y1=(vertical?a.bottom:a.y+a.height/2)-area.y;
      const x2=(vertical?b.x+b.width/2:b.left)-area.x,y2=(vertical?b.top:b.y+b.height/2)-area.y;
      const d=vertical?`M${x1},${y1} C${x1},${(y1+y2)/2} ${x2},${(y1+y2)/2} ${x2},${y2}`:
        `M${x1},${y1} C${(x1+x2)/2},${y1} ${(x1+x2)/2},${y2} ${x2},${y2}`;
      const on=highlighted.has(edge.to)&&highlighted.has(edge.from);
      linesBox.append(svg("path",{d,fill:"none",stroke:on?"#4c7449":"#9bac97","stroke-width":on?2:1,
        "stroke-dasharray":edge.support==="cited"?"none":"3 3","marker-end":`url(#arrow-${on?"on":"off"})`}));
    }
  }
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(connect);};
  const observer=new ResizeObserver(schedule);observer.observe(graph);
  function select(id){
    const step=trace.nodes.find(n=>n.id===id);
    if(!step)return;
    active=id;highlighted=new Set([id]);
    for(let pass=0;pass<3;pass++) for(const edge of trace.edges) if(highlighted.has(edge.to))highlighted.add(edge.from);
    for(const [key,button] of buttons){button.setAttribute("aria-pressed",String(key===id));button.dataset.ancestry=String(highlighted.has(key));}
    const info=describeStep(step,trace.mode);
    inspector.replaceChildren(element("b",info.heading),element("p",info.description));
    if(info.code) inspector.append(element("code",info.code));
    schedule();
  }
  function show(next){
    trace=next;buttons.clear();nodesBox.replaceChildren();linesBox.replaceChildren();alternative.replaceChildren();inspector.replaceChildren();
    graph.hidden=!next;inspector.hidden=!next;
    if(!next)return;
    const order=element("ol");
    for(const step of trace.nodes){
      const info=describeStep(step,trace.mode),button=element("button");
      button.type="button";button.className="trace-node";button.dataset.node=step.id;button.dataset.role=step.role;
      button.dataset.side=step.side;button.dataset.support=step.support;
      button.setAttribute("aria-label",`${info.tag}. ${info.title}. ${info.sub}.`);
      button.append(element("small",info.tag),element("strong",info.title),element("span",info.sub));
      button.addEventListener("click",()=>select(step.id));
      button.addEventListener("keydown",event=>{
        const side=step.side==="both"?"after":step.side,other=side==="before"?"after":"before";
        let move=null;
        if(event.key==="ArrowRight")move=trace.edges.find(edge=>edge.from===step.id)?.to;
        if(event.key==="ArrowLeft")move=trace.edges.filter(edge=>edge.to===step.id).at(-1)?.from;
        if(["ArrowUp","ArrowDown"].includes(event.key)&&step.side!=="both")move=other+"-"+step.role;
        if(event.key==="End")move="difference";
        if(event.key==="Home")move=side+"-line";
        if(move){event.preventDefault();buttons.get(move)?.focus();select(move);}
      });
      buttons.set(step.id,button);nodesBox.append(button);
      const li=element("li");li.append(element("b",info.heading+". "),document.createTextNode(info.description));if(info.code)li.append(element("code",info.code));
      if(info.identity)li.append(element("code","Document SHA-256 (decoded UTF-8)  "+info.identity));order.append(li);
    }
    alternative.append(order);select("difference");
  }
  return {show};
}
