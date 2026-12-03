import assert from 'node:assert/strict';
import {compileFont} from '../typecase/font.js';
import {layout} from '../typecase/layout.js';
import {fitContourArcs} from '../typecase/inspect/fit-arc-pair.js';
import {arcPairDistance,pointArcDistance,qPoint} from '../typecase/inspect/arc-geometry.js';
import {regionDistance} from '../typecase/inspect/region-distance.js';
import {overlapArea,pointInRegion,regionToTriangles} from '../typecase/inspect/triangulate.js';
import {fitAffine,applyAffine,residual} from '../typecase/inspect/affine.js';
import {calibrate} from '../typecase/inspect/calibration.js';
import {glyphRegion,approvedClearance,allEdges,PT_TO_MM} from '../typecase/inspect/print-proof.js';
import {inspectClearance} from '../typecase/inspect/clearance-inspection.js';

const M=(...pts)=>pts.map(([x,y],i)=>[i?'L':'M',x,y]);
// 圆角外框 + 内孔的“O 形”大字，内孔放得下一枚小字。
const Oouter=[['M',20,340],['Q',20,699,303,699],['Q',584,699,584,340],
  ['Q',584,-18,303,-18],['Q',20,-18,20,340]];
const Ohole=[['M',160,340],['Q',160,540,303,540],['Q',445,540,445,340],
  ['Q',445,140,303,140],['Q',160,140,160,340]];
const O={ch:'O',advance:604,contours:[Oouter,Ohole]};
// 小方块字，边长 120 单位。
const S={ch:'·',advance:300,contours:[M([90,280],[210,280],[210,400],[90,400])]};
// 直线条字，用于跨行/隔字邻字误归属。
const I={ch:'I',advance:240,contours:[M([100,20],[140,20],[140,680],[100,680])]};
const font=compileFont({units:1000,ascent:750,descent:210,fallback:'O',
  glyphs:[O,S,I],pairs:[]});
const settings={text:'OI\nIO',kerning:false,spacing:1.15,size:92,align:'left'};
const scale=92/1000*PT_TO_MM;

// CAL_M/CAL_T 是“照片 -> 纸面毫米”的真值仿射（det>0，不翻转纸面）。
// 取 12° 旋转 + x 向 1.0、y 向 0.9 的各向异性缩放，再平移。
const _ang=12*Math.PI/180,_c=Math.cos(_ang),_s=Math.sin(_ang);
const CAL_M=[
  [_c,-0.9*_s],
  [_s, 0.9*_c],
];
const CAL_T=[1.7,-0.9];
function photoOf(paper){
  return inverseAffinePhoto(CAL_M,CAL_T,paper);
}
function inverseAffinePhoto(m,t,paper){
  const det=m[0][0]*m[1][1]-m[0][1]*m[1][0];
  assert(det>0,'真值校准不得翻转纸面。');
  const X=paper[0]-t[0],Y=paper[1]-t[1];
  return [(m[1][1]*X-m[0][1]*Y)/det,(-m[1][0]*X+m[0][0]*Y)/det];
}

const scenarios={
  // 1) 两条二次弧在采样顶点之间逼近：重采样椭圆轮廓后拟合，弧点应贴回原曲线。
  arcPair(){
    const cx=300,cy=340,rx=200,ry=260;
    const radialError=(N)=>{
      const verts=[];
      for(let i=0;i<N;i++){
        const a=2*Math.PI*i/N;
        verts.push([cx+rx*Math.cos(a),cy+ry*Math.sin(a)]);
      }
      const arcs=fitContourArcs(verts,true);
      assert.equal(arcs.length,2*N,'每个采样跨间须有两条弧。');
      let maxErr=0;
      for(const arc of arcs)for(let k=0;k<=10;k++){
        const p=qPoint(arc,k/10);
        // 用真实椭圆参数反解最近点，得到毫米/单位量级的真实径向偏差。
        const ang=Math.atan2((p[1]-cy)/ry,(p[0]-cx)/rx);
        const exact=[cx+rx*Math.cos(ang),cy+ry*Math.sin(ang)];
        maxErr=Math.max(maxErr,Math.hypot(p[0]-exact[0],p[1]-exact[1]));
      }
      return maxErr;
    };
    const coarse=radialError(16);
    const fine=radialError(64);
    assert(coarse<6,`粗采样弧逼近误差过大：${coarse}`);
    assert(fine<0.5,`密采样弧逼近应收敛，实际误差：${fine}`);
    assert(fine<coarse/10,'加密采样后误差应显著下降。');
    // 两条弧在接缝处共享端点且切向一致（控制点与接缝共线）。
    const verts=[];
    for(let i=0;i<16;i++){
      const a=2*Math.PI*i/16;
      verts.push([cx+rx*Math.cos(a),cy+ry*Math.sin(a)]);
    }
    const arcs=fitContourArcs(verts,true);
    const [a1,a2]=arcs.slice(0,2);
    assert.deepEqual(a1.c,a2.a);
    const tA=[a1.c[0]-a1.b[0],a1.c[1]-a1.b[1]];
    const tB=[a2.b[0]-a2.a[0],a2.b[1]-a2.a[1]];
    const cross=tA[0]*tB[1]-tA[1]*tB[0];
    assert(Math.abs(cross)<1e-9,'接缝切向应连续。');
  },

  // 2) 一处小字在大字孔里：孔边与小字的最近距离须为正净空，点落在孔轮廓上。
  glyphInHole(){
    const plan=layout(font,{...settings,text:'O·'});
    const big=glyphRegion(plan,0,0);
    const small=glyphRegion(plan,0,1);
    // 把小字平移进 O 的孔中央（毫米坐标）。
    const holeRing=big.contours[1];
    const hx=(Math.min(...holeRing.map(p=>p[0]))+Math.max(...holeRing.map(p=>p[0])))/2;
    const hy=(Math.min(...holeRing.map(p=>p[1]))+Math.max(...holeRing.map(p=>p[1])))/2;
    const sx=(Math.min(...small.contours[0].map(p=>p[0]))+Math.max(...small.contours[0].map(p=>p[0])))/2;
    const sy=(Math.min(...small.contours[0].map(p=>p[1]))+Math.max(...small.contours[0].map(p=>p[1])))/2;
    const shifted={contours:small.contours.map(r=>r.map(([x,y])=>[x+hx-sx,y+hy-sy])),
      label:{...small.label,ch:'·'}};
    assert(pointInRegion([hx,hy],big.contours)===false,'孔内不属于墨迹。');
    assert(pointInRegion([hx,hy],shifted.contours)===true,'小字墨迹位于孔内。');
    const r=regionDistance(big,shifted);
    assert.equal(r.status,'clear');
    assert(r.distance>0,'孔里有字应报正净空。');
    assert(r.labelA.contour===1,'最近边应来自孔轮廓而非外轮廓。');

    // 直壁矩形夹具给出可解析的最近距离，独立核对 0.01mm 精度。
    // 外框 [0,10]×[0,10]，孔 [3,7]×[3,7]；小字 [4,5]×[4,5] 位于孔内，
    // 到孔左/右壁净空为 1，到上/下壁也为 1。
    const frame={contours:[[[0,0],[10,0],[10,10],[0,10]],[[3,3],[3,7],[7,7],[7,3]]],label:{ch:'口'}};
    const tiny={contours:[[[4,4],[5,4],[5,5],[4,5]]],label:{ch:'·'}};
    const exact=regionDistance(frame,tiny);
    assert.equal(exact.status,'clear');
    assert(Math.abs(exact.distance-1)<=0.01,`直壁净空应为 1mm，实测 ${exact.distance}`);
    // 向右平移 2mm 后小字右边缘 x=7 与孔右壁刚好相切为零。
    const touch={contours:tiny.contours.map(ring=>ring.map(([x,y])=>[x+2,y])),label:tiny.label};
    const t=regionDistance(frame,touch);
    assert.equal(t.status,'tangent');
    assert.equal(t.distance,0);
    // 再推进 1mm，小字越过孔壁进入外框墨迹，报重叠且有共同面积。
    const over={contours:tiny.contours.map(ring=>ring.map(([x,y])=>[x+3,y])),label:tiny.label};
    const o=regionDistance(frame,over);
    assert.equal(o.status,'overlap');
    assert(o.overlapArea>0);
    assert(o.distance<0);
  },

  // 3) 斜拍且误标一个标尺点：鲁棒仿射校准应剔除误标点，反算误差在限内。
  skewCalibration(){
    const paperPts=[[4,4],[60,4],[60,40],[4,40],[30,22],[10,30],[50,12],[30,38]];
    const photo=photoOf;
    const rulers=paperPts.map((p,i)=>({id:`R${i+1}`,photo:photo(p),paper:p}));
    // R5 标错：纸面编号位置写成另一点，但照片仍拍在真实位置。
    rulers[4]={...rulers[4],paper:[30,8]};
    const tol={x:0.015,y:0.015};
    const result=calibrate(rulers,tol);
    assert.equal(result.status,'ok');
    assert(result.alternatives[0].support>=7,'应解释至少七个正确标尺点。');
    assert(result.rejectedRulerIds.includes('R5'),'误标点 R5 应被剔除。');
    assert(!result.rejectedRulerIds.includes('R1'));
    const cal=result.alternatives[0].cal;
    assert(cal.det>0,'校准不得翻转纸面。');
    for(const r of rulers.filter(r=>r.id!=='R5')){
      const e=residual(cal,r.photo,r.paper);
      assert(e.ex<=tol.x&&e.ey<=tol.y,`${r.id} 横纵误差超限。`);
    }
    // 反算一枚照片点回到纸面，毫米误差 ≤0.01。
    const back=applyAffine(cal,photo(paperPts[0]));
    assert(Math.hypot(back[0]-paperPts[0][0],back[1]-paperPts[0][1])<=0.01);
  },

  // 4) 端到端：斜拍印样 + 误标标尺 + 一个测点对应隔行邻字，须退回补测并保留原校样。
  endToEndReturn(){
    const plan=layout(font,settings);
    const edges=allEdges(plan);
    const paperPts=[[4,4],[60,4],[60,40],[4,40],[30,22],[10,30],[50,12],[30,38]];
    const photo=photoOf;
    const rulers=paperPts.map((p,i)=>({id:`R${i+1}`,photo:photo(p),paper:p}));
    rulers[4]={...rulers[4],paper:[30,8]};
    // 选第一行 O 与 I 的相邻墨迹边界。
    const selA={row:0,index:0,contour:0};
    const selB={row:0,index:1,contour:0};
    const approved=approvedClearance(plan,selA,selB);
    assert(approved.distance>0&&approved.status==='clear');
    // 测点 A 取 O 最近点；测点 B 不取同行 I，而取第二行 I 的一条边（隔行邻字）。
    const nearestA=approved.intended.pointA;
    const secondRowI=edges.find(e=>e.row===1&&e.index===1&&e.contour===0);
    const wrongPoint=secondRowI.mid;
    const out=inspectClearance({
      layout:plan,selectorA:selA,selectorB:selB,
      rulers,rulerTolerance:{x:0.015,y:0.015},
      photoPoints:[
        {id:'P1',photo:photo(nearestA),expectedBoundaryId:'r0g0c0'},
        {id:'P2',photo:photo(wrongPoint),expectedBoundaryId:'r0g1c0'},
      ],
      edgeTolerance:0.05,pointTolerance:0.05,
    });
    assert.equal(out.status,'return-for-remeasure');
    assert.equal(out.retainOriginalProof,true);
    const bad=out.attributions.find(a=>a.pointId==='P2');
    assert.equal(bad.status,'wrong-ownership');
    assert(bad.nearest.edge.row===1,'须识别出该点属于隔行邻字。');
    assert(out.reasons.some(t=>t.includes('原校样保留')));
  },

  // 5) 端到端采信：两点落在所选边界、位于预定最近位置时，报告实测间距与净空差。
  endToEndAccept(){
    const plan=layout(font,settings);
    const paperPts=[[4,4],[60,4],[60,40],[4,40],[30,22],[10,30],[50,12],[30,38]];
    const photo=photoOf;
    const rulers=paperPts.map((p,i)=>({id:`R${i+1}`,photo:photo(p),paper:p}));
    const selA={row:0,index:0,contour:0};
    const selB={row:0,index:1,contour:0};
    const approved=approvedClearance(plan,selA,selB);
    const out=inspectClearance({
      layout:plan,selectorA:selA,selectorB:selB,
      rulers,rulerTolerance:{x:0.015,y:0.015},
      photoPoints:[
        {id:'P1',photo:photo(approved.intended.pointA),expectedBoundaryId:'r0g0c0'},
        {id:'P2',photo:photo(approved.intended.pointB),expectedBoundaryId:'r0g1c0'},
      ],
      edgeTolerance:0.05,pointTolerance:0.05,
    });
    assert.equal(out.status,'accepted');
    assert(Math.abs(out.measuredGap-approved.distance)<=0.01);
    assert(Math.abs(out.deviation)<=0.01);
    assert.equal(out.onNearestPosition,true);
    assert.equal(out.signOff,true);
    assert(out.calibration.support===8);
  },

  // 6) 远离窄缝的一对点不能签核最小净空。
  farPointsRejected(){
    const plan=layout(font,settings);
    const paperPts=[[4,4],[60,4],[60,40],[4,40],[30,22],[10,30],[50,12],[30,38]];
    const truth=fitAffine([[[0,0],[0,0]],[[1,0],[1,0]],[[0,1],[0,1]]].map(([u,v])=>[u,v]));
    const photo=(p)=>applyAffine(truth,p);
    const rulers=paperPts.map((p,i)=>({id:`R${i+1}`,photo:photo(p),paper:p}));
    const selA={row:0,index:0,contour:0};
    const selB={row:0,index:1,contour:0};
    const approved=approvedClearance(plan,selA,selB);
    const edges=allEdges(plan);
    // 取同边界上离最近点最远的边中点。
    const farA=edges.filter(e=>e.boundaryId==='r0g0c0')
      .map(e=>({e,d:Math.hypot(e.mid[0]-approved.intended.pointA[0],e.mid[1]-approved.intended.pointA[1])}))
      .sort((a,b)=>b.d-a.d)[0].e.mid;
    const out=inspectClearance({
      layout:plan,selectorA:selA,selectorB:selB,
      rulers,rulerTolerance:{x:0.015,y:0.015},
      photoPoints:[
        {id:'P1',photo:photo(farA),expectedBoundaryId:'r0g0c0'},
        {id:'P2',photo:photo(approved.intended.pointB),expectedBoundaryId:'r0g1c0'},
      ],
      edgeTolerance:0.05,pointTolerance:0.05,
    });
    assert.equal(out.status,'accepted','边界归属仍正确，流程可采信数据。');
    assert.equal(out.onNearestPosition,false);
    assert.equal(out.signOff,false,'远离窄缝不得签核最小净空。');
  },

  // 7) 三角剖分与重叠面积：带孔区域的轮廓面积与 even-odd 墨迹判定正确。
  triangulation(){
    const outer=[[0,0],[10,0],[10,10],[0,10]];
    const hole=[[3,3],[3,7],[7,7],[7,3]];
    const tris=regionToTriangles([outer,hole]);
    // 外环扇形面积 100，孔轮廓扇形面积 16，孔由 even-odd 点判定扣减而非负面积三角形。
    const area=tris.reduce((s,t)=>s+Math.abs((t[1][0]-t[0][0])*(t[2][1]-t[0][1])-(t[2][0]-t[0][0])*(t[1][1]-t[0][1]))/2,0);
    assert(Math.abs(area-116)<1e-9);
    assert.equal(pointInRegion([1,1],[outer,hole]),true);
    assert.equal(pointInRegion([5,5],[outer,hole]),false);
    const overlap=overlapArea([outer,hole],[[[2,2],[6,2],[6,6],[2,6]]]);
    // 方块 [2,6]² 面积 16，其中 [3,6]²（面积 9）落入孔内非墨迹，共同墨迹 = 16-9 = 7。
    assert(Math.abs(overlap-7)<0.05,`重叠面积应为 7，实测 ${overlap}`);
  },

  // 8) 并列校准：存在多个同样可信（支持数相同）的仿射解，须交由上层判定是否补查标尺。
  calibrationTie(){
    // 两组空间分离、旋转不同的三点簇：任意三个非共线标尺点都能确定一条精确仿射，
    // 因而存在多个并列最大一致集，无法单凭支持点数选出唯一校准。
    const a=8*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
    const m1=[[1,0],[0,1]],m2=[[c,-s],[s,c]];
    const inv=(m,p)=>{
      const d=m[0][0]*m[1][1]-m[0][1]*m[1][0];
      return [(m[1][1]*p[0]-m[0][1]*p[1])/d,(-m[1][0]*p[0]+m[0][0]*p[1])/d];
    };
    const g1=[[10,10],[20,10],[10,20]].map((p,i)=>({id:`T${i}`,photo:inv(m1,p),paper:p}));
    const g2=[[60,60],[70,60],[60,70]].map((p,i)=>({id:`U${i}`,photo:inv(m2,p),paper:p}));
    const rulers=[...g1,...g2];
    const result=calibrate(rulers,{x:0.005,y:0.005});
    assert.equal(result.status,'ok');
    const supports=result.alternatives.map(x=>x.support);
    assert(Math.max(...supports)===3,'无四点共容时最大一致集为三点。');
    assert(result.alternatives.length>=2,'存在并列校准。');
  },

  // 9) 端到端：同样可信的并列校准使实测间距分歧超过 0.01mm，先补查标尺。
  endToEndCalibrationTie(){
    const plan=layout(font,settings);
    // 两簇各三个标尺点，分别服从尺度 1.0 与 1.02 的仿射，形成并列可信校准。
    const m1=[[1,0],[0,1]],m2=[[1.02,0],[0,1.02]];
    const inv=(m,p)=>{
      const d=m[0][0]*m[1][1]-m[0][1]*m[1][0];
      return [(m[1][1]*p[0]-m[0][1]*p[1])/d,(-m[1][0]*p[0]+m[0][0]*p[1])/d];
    };
    const g1=[[10,10],[20,10],[10,20]].map((p,i)=>({id:`T${i}`,photo:inv(m1,p),paper:p}));
    const g2=[[60,60],[70,60],[60,70]].map((p,i)=>({id:`U${i}`,photo:inv(m2,p),paper:p}));
    const rulers=[...g1,...g2];
    // 两枚照片测点：在两种校准下反算出的纸面间距差异约 2%，远超 0.01mm。
    const photoPoints=[
      {id:'P1',photo:inv(m1,[12,12]),expectedBoundaryId:'r0g0c0'},
      {id:'P2',photo:inv(m1,[18,18]),expectedBoundaryId:'r0g1c0'},
    ];
    const out=inspectClearance({
      layout:plan,
      selectorA:{row:0,index:0,contour:0},
      selectorB:{row:0,index:1,contour:0},
      rulers,rulerTolerance:{x:0.005,y:0.005},
      photoPoints,edgeTolerance:0.05,pointTolerance:0.05,
    });
    assert.equal(out.status,'ruler-recheck');
    assert.equal(out.stage,'calibration');
    assert.equal(out.retainOriginalProof,true);
    assert(out.reason.includes('0.01'),`须因间距分歧补查标尺：${out.reason}`);
  },
};

const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的抽检场景 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
