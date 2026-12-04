import {guidesSvg} from './guides-svg.js';
import {bounds} from './bounds.js';
import {flatten} from './polygons.js';
import {buildProofModel} from './plates.js';

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, char => `\\u${char.codePointAt(0).toString(16).padStart(4,'0')}`)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function manifestMetadata(manifest) {
  if (!manifest) return '';
  const json = JSON.stringify(manifest, null, 2);
  return `<metadata id="revision-manifest" data-format="${escapeXml(manifest.format)}">${escapeXml(json)}</metadata>`;
}

export function proofSvg(layout,guides,options={}){
  const {scale,width,height,lines}=layout;
  const model=options.model ?? buildProofModel(layout);
  const selectedInstanceId=options.selectedInstanceId ?? null;
  let x0=0,x1=width,y0=0,y1=height;
  for(const line of lines)for(const item of line.glyphs){
    const x=line.offset+item.x,y=line.baseline;
    const box=bounds(flatten(item.glyph,layout.font.units*.006));
    if(box){x0=Math.min(x0,x+box[0]);x1=Math.max(x1,x+box[2]);y0=Math.min(y0,y-box[3]);y1=Math.max(y1,y-box[1]);}
  }
  const margin=16/scale,w=x1-x0+2*margin,h=y1-y0+2*margin;
  const defs=`<defs>${model.plates.map(plate=>
    `<path id="${escapeXml(plate.id)}" d="${escapeXml(plate.d)}" fill-rule="evenodd" data-ink-key="${escapeXml(plate.inkKey)}" data-characters="${escapeXml(plate.chars.join(''))}" data-instances="${escapeXml(plate.occurrenceIds.join(' '))}"/>`
  ).join('')}</defs>`;
  const instanceElements=lines.flatMap((line,row)=>line.glyphs.map((item,index)=>{
    const x=line.offset+item.x,y=line.baseline;
    const plateId=model.assignments.get(item.instanceId);
    const instance=model.instances.find(record=>record.id===item.instanceId);
    const revision=options.manifest?.revisions?.find(step=>step.targetInstanceId===item.instanceId && options.manifest.history.appliedIds.at(-1)===step.id)
      ?? options.manifest?.revisions?.filter(step=>step.targetInstanceId===item.instanceId).at(-1) ?? null;
    const color=item.missing?'#a82c1c':'#282625';
    const classes=['glyph-instance'];
    if(item.instanceId===selectedInstanceId)classes.push('selected');
    if(revision)classes.push('revised');
    const revisionAttributes=revision?[
      `data-revision-id="${escapeXml(revision.id)}"`,
      `data-revision-from-plate="${escapeXml(revision.fromPlateId)}"`,
      `data-revision-to-plate="${escapeXml(revision.toPlateId)}"`,
      `data-revision-match="${revision.matchedExistingPlate?'existing':'independent'}"`,
    ].join(' '):'';
    return `<use id="${escapeXml(item.instanceId)}" class="${classes.join(' ')}" xmlns:xlink="http://www.w3.org/1999/xlink" href="#${escapeXml(plateId)}" xlink:href="#${escapeXml(plateId)}" transform="translate(${x} ${y}) scale(1 -1)" fill="${color}" fill-rule="evenodd" aria-label="${escapeXml(`第${row+1}行第${index+1}字 ${item.source}，字模 ${plateId}`)}" data-instance-id="${escapeXml(item.instanceId)}" data-row="${row+1}" data-index="${index+1}" data-char="${escapeXml(item.source)}" data-missing="${item.missing?'true':'false'}" data-line-offset="${line.offset}" data-pen-x="${item.x}" data-x="${x}" data-baseline="${y}" data-advance="${item.glyph.advance}" data-adjust="${item.adjust}" data-plate-id="${escapeXml(plateId)}" ${revisionAttributes} ${item.instanceId===selectedInstanceId?'data-selected="true"':''}></use>`;
  }));
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.ceil(w*scale)}" height="${Math.ceil(h*scale)}" viewBox="${x0-margin} ${y0-margin} ${w} ${h}" data-revision-format="${escapeXml(options.manifest?.format ?? 'spacing-proof-plate/1')}">${manifestMetadata(options.manifest)}<rect x="${x0-margin}" y="${y0-margin}" width="${w}" height="${h}" fill="#fffdf4"/>${guides?guidesSvg(layout):''}${defs}${instanceElements.join('')}</svg>`;
}
