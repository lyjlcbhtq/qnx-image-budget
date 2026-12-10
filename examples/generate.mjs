// Generate original binary PGM images and the browser's matching example inventory.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { folderReader } from "../host.mjs";
import { compare,evidenceTrace,inspectInput } from "../engine.mjs";

const here = fileURLToPath(new URL(".",import.meta.url)), payloads = join(here,"payloads");
await mkdir(payloads,{recursive:true});

function graymap(width,height,legend=false) {
  const raster = Buffer.alloc(width*height);
  const stops = [[.09,.79],[.27,.58],[.44,.61],[.65,.35],[.90,.23]];
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const px=x/width, py=y/height;
    let tone = (x%24<1 || y%24<1) ? 195 : 226;
    if (legend) tone = ((x>>3)+(y>>3))%4===0 ? 65 : 215;
    else {
      for (let i=1;i<stops.length;i++) {
        const [ax,ay]=stops[i-1], [bx,by]=stops[i]; const dx=bx-ax, dy=by-ay;
        const fraction=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy)));
        if (Math.hypot(px-ax-fraction*dx,py-ay-fraction*dy)<.012) tone=52;
      }
      for (const [sx,sy] of stops) {
        const distance=Math.hypot(px-sx,py-sy);
        if (distance<.025) tone=32;
        if (distance<.014) tone=249;
      }
    }
    raster[y*width+x]=tone;
  }
  return Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`),raster]);
}

const revised = graymap(320,320);
const files = new Map([
  ["map-r17.pgm",graymap(256,256)],["map-r18.pgm",revised],["standby-r18.pgm",revised],
  ["legend.pgm",graymap(128,32,true)],["stops.csv",Buffer.from("sequence,stop\n1,Orchard\n2,Lantern\n3,Library\n4,Glasshouse\n5,Oriole\n")],
]);
for (const [name,bytes] of files) await writeFile(join(payloads,name),bytes);
const resolve = await folderReader(payloads);
const inventory = Object.fromEntries(await Promise.all([...files.keys()].map(async name=>[name,await resolve(name)])));
const names=["r17","r18","r18-linked"];
const builds=Object.fromEntries(await Promise.all(names.map(async name=>[name,await readFile(join(here,name+".build"),"utf8")])));
await writeFile(join(here,"demo.mjs"),`// Generated from the actual example files by node examples/generate.mjs.\nexport const builds = ${JSON.stringify(builds,null,2)};\nexport const inventory = ${JSON.stringify(inventory,null,2)};\n`);
const [before,after]=await Promise.all(["r17","r18"].map(name=>inspectInput("build",builds[name],name+".build",resolve)));
const trace=evidenceTrace(compare(before,after),"/usr/share/lineboard/map.pgm");
await writeFile(join(here,"map-trace.json"),JSON.stringify(trace,null,2)+"\n");
