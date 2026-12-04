import {buildRevisionManifest, buildRevisionTrace} from './revision.js';
import {buildProofModel} from './plates.js';
import {proofSvg} from './proof-svg.js';

// One entry point for the browser and the reproducible revision check.
// It replays the current undo stack, builds the shared plate registry, embeds
// the revision manifest, and freezes the instance-positioned SVG.
export function renderRevisionProof(font,settings,history,options={}) {
  const trace=buildRevisionTrace(font,settings,history);
  const model=buildProofModel(trace.layout);
  const manifest=buildRevisionManifest(font,settings,trace);
  const svg=proofSvg(trace.layout,options.guides ?? true,{
    model,
    manifest,
    selectedInstanceId:options.selectedInstanceId ?? null,
  });
  return {svg,layout:trace.layout,model,manifest,trace};
}
