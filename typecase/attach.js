import {flatten} from './polygons.js';
import {contact} from './contact.js';
import {inside} from './inside.js';
// 附标相接定位。字库给基字和附标提供相接位置：每个类别 1–4 个候选，按位移升序，
// 第一个即"最靠近"。附标可以接在基字或另一个附标上；附标本身不加横向推进，
// 基字两侧仍用原字偶。候选必须保证同簇墨迹不互穿，并在实际行上避开隔壁字的墨迹。
export function clusterize(items){
  const groups=[];
  for(const item of items){
    if(item.glyph.mark){
      if(!groups.length)throw Error('附标前面没有可相接的基字。');
      groups.at(-1).marks.push(item);
    }else groups.push({base:item,marks:[]});
  }
  for(const group of groups){
    group.items=[group.base,...group.marks];
    group.parents=group.marks.map((mark,mi)=>{
      for(let j=mi;j>=0;j--)if(group.items[j].glyph.anchors?.[mark.glyph.mark])return j;
      throw Error(`字库没有给附标 ${mark.source}（第 ${mark.index+1} 字）提供相接位置。`);
    });
  }
  return groups;
}
const move=(paths,x,y)=>paths.map(path=>path.map(([u,v])=>[u+x,v+y]));
const name=item=>`${item.source}（第 ${item.index+1} 字）`;
function context(font){
  const cache=new Map(),tolerance=font.units*.006;
  return glyph=>{if(!cache.has(glyph))cache.set(glyph,flatten(glyph,tolerance));return cache.get(glyph);};
}
// 一簇在选定候选下的位置：基字在原位，附标位置随父级逐级传递。
function place(group,choices){
  const pos=[{x:group.base.x,y:0}];
  group.marks.forEach((mark,mi)=>{
    const parent=group.items[group.parents[mi]];
    const [ax,ay]=parent.glyph.anchors[mark.glyph.mark][choices[mi]];
    const [hx,hy]=mark.glyph.hang,p=pos[group.parents[mi]];
    pos.push({x:p.x+ax-hx,y:p.y+ay-hy});
  });
  return pos;
}
function* product(domains){
  if(!domains.length){yield [];return;}
  for(const head of domains[0])for(const tail of product(domains.slice(1)))yield [head,...tail];
}
// 枚举一簇的全部候选组合，标注同簇互穿与碰固定墨迹（各基字）的组合。
function layouts(group,pathsOf,fixed){
  const domains=group.marks.map((mark,mi)=>group.items[group.parents[mi]].glyph.anchors[mark.glyph.mark].map((_,c)=>c));
  const out=[];
  for(const choices of product(domains)){
    const placed=place(group,choices).map((p,i)=>{
      const item=group.items[i];
      return {item,x:p.x,y:p.y,paths:move(pathsOf(item.glyph),p.x,p.y)};
    });
    const selfHit=[],fixedHit=[];
    for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++)
      if(contact(placed[i].paths,placed[j].paths))selfHit.push([placed[i].item,placed[j].item]);
    for(const p of placed.slice(1))for(const f of fixed)if(contact(p.paths,f.paths))fixedHit.push([p.item,f.item]);
    out.push({choices,placed,cost:choices.reduce((a,b)=>a+b,0),selfHit,fixedHit});
  }
  return out;
}
const usable=layout=>!layout.selfHit.length&&!layout.fixedHit.length;
const byCost=(a,b)=>a.cost-b.cost||a.choices.join(',').localeCompare(b.choices.join(','));
// 回溯搜索总位移最小的合规组合；先给某簇选最靠近的位置可能阻塞后面的簇，须能回退。
function solve(perGroup){
  let best=null;const chosen=[];
  (function dfs(k,marks,cost){
    if(best&&cost>=best.cost)return;
    if(k===perGroup.length){best={cost,layouts:chosen.slice()};return;}
    for(const layout of perGroup[k]){
      const mine=layout.placed.slice(1);
      if(mine.some(p=>marks.some(q=>contact(p.paths,q.paths))))continue;
      chosen.push(layout);dfs(k+1,marks.concat(mine),cost+layout.cost);chosen.pop();
    }
  })(0,[],0);
  return best;
}
// 无解时定位：逐簇累积可行前缀，在第一组不可行的簇上说明是哪些原标记及相邻字造成的。
function explain(groups,perGroup){
  let feasible=[[]];
  for(let k=0;k<groups.length;k++){
    const ok=perGroup[k].filter(usable);
    const next=[];
    for(const prefix of feasible)for(const layout of ok){
      const prev=prefix.flatMap(l=>l.placed.slice(1));
      if(layout.placed.slice(1).every(p=>prev.every(q=>!contact(p.paths,q.paths))))next.push([...prefix,layout]);
    }
    if(next.length){feasible=next;continue;}
    return blame(groups,k,perGroup[k],feasible);
  }
  return '各簇都有合规位置。';
}
function blame(groups,k,layouts,feasible){
  const group=groups[k],details=[],culprits=new Map();
  const indict=item=>culprits.set(item.index,item);
  for(const mark of group.marks)indict(mark);
  for(const layout of layouts){
    const tag=layout.choices.map((c,mi)=>`${group.marks[mi].source}→候选${c+1}`).join('，');
    if(layout.selfHit.length){details.push(`布局（${tag}）：同簇墨迹互穿`);continue;}
    if(layout.fixedHit.length){
      for(const [mark,base] of layout.fixedHit){details.push(`布局（${tag}）：附标 ${name(mark)} 与相邻字 ${name(base)} 墨迹互穿`);indict(base);}
      continue;
    }
    const blockers=new Map();
    for(const prefix of feasible){
      const hits=new Set();
      for(const p of layout.placed.slice(1))for(const l of prefix)for(const q of l.placed.slice(1))
        if(contact(p.paths,q.paths))hits.add(q.item);
      for(const item of hits)blockers.set(item,(blockers.get(item)??0)+1);
    }
    const hard=[...blockers.entries()].filter(([,n])=>n===feasible.length).map(([item])=>item);
    for(const item of hard.length?hard:blockers.keys())indict(item);
    details.push(hard.length?`布局（${tag}）：与 ${hard.map(name).join('、')} 在其全部 ${feasible.length} 个可行位置下互穿`
      :`布局（${tag}）：与前面各簇的每种可行位置组合均互穿`);
  }
  const list=[...culprits.values()].sort((a,b)=>a.index-b.index);
  const marks=list.filter(i=>i.glyph.mark),bases=list.filter(i=>!i.glyph.mark);
  const parts=[];
  if(marks.length)parts.push(`原标记 ${marks.map(name).join('、')}`);
  if(bases.length)parts.push(`相邻字 ${bases.map(name).join('、')}`);
  return [`第 ${k+1} 簇（基字 ${name(group.base)}）的附标选不出合规位置：`,...details,`结论：由${parts.join('及')}共同造成。`].join('\n');
}
// 排版入口：为行内每簇的每个附标选定候选位置，把结果写回各字形（x、y、choice）。
export function attach(font,line){
  const groups=clusterize(line.glyphs);
  if(!groups.some(g=>g.marks.length))return line;
  const pathsOf=context(font);
  const fixed=groups.map(g=>({item:g.base,paths:move(pathsOf(g.base.glyph),g.base.x,0)}));
  const perGroup=groups.map(g=>layouts(g,pathsOf,fixed));
  const best=solve(perGroup.map(list=>list.filter(usable).sort(byCost)));
  if(!best)throw Error(explain(groups,perGroup));
  for(const layout of best.layouts)layout.placed.forEach((p,i)=>{
    if(i)Object.assign(p.item,{x:p.x,y:p.y,choice:layout.choices[i-1]});
  });
  line.choices=best.layouts.map(l=>l.choices);
  return line;
}
// 贪心对照：每簇每个附标按候选顺序取第一个不碰已放墨迹者，用于演示"最靠近"的阻塞。
export function greedy(font,line){
  const groups=clusterize(line.glyphs),pathsOf=context(font);
  const fixed=groups.map(g=>({item:g.base,paths:move(pathsOf(g.base.glyph),g.base.x,0)}));
  const placed=[];
  for(let gi=0;gi<groups.length;gi++){
    const group=groups[gi],pos=[{x:group.base.x,y:0}],mine=[fixed[gi]];
    for(let mi=0;mi<group.marks.length;mi++){
      const mark=group.marks[mi],anchors=group.items[group.parents[mi]].glyph.anchors[mark.glyph.mark];
      const tries=[];
      for(let c=0;c<anchors.length;c++){
        const [ax,ay]=anchors[c],[hx,hy]=mark.glyph.hang,p0=pos[group.parents[mi]];
        const p={x:p0.x+ax-hx,y:p0.y+ay-hy},paths=move(pathsOf(mark.glyph),p.x,p.y);
        const hits=new Set();
        for(const q of [...mine,...placed,...fixed])if(contact(paths,q.paths))hits.add(q.item);
        tries.push({candidate:c,x:p.x,y:p.y,hits:[...hits]});
        if(!hits.size){pos.push(p);mine.push({item:mark,paths});break;}
      }
      if(tries.at(-1).hits.length)return {ok:false,group:gi,mark:mi,tries,groups};
    }
    placed.push(...mine.slice(1));
  }
  return {ok:true};
}
// 校样定位：按字体单位坐标找到墨迹下的字形，回到原输入字符（附标优先于基字）。
export function locate(font,line,px,py){
  const pathsOf=context(font);
  for(const item of [...line.glyphs].reverse())
    if(inside(move(pathsOf(item.glyph),item.x,item.y??0),[px,py]))return item;
  return null;
}
