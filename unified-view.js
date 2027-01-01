import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// A single viewer per dossier. Selection uses stable part IDs from the archive.
export function mountViewer(root, config, onSelect, initialPart) {
 const $=s=>root.querySelector(s), stage=$('.model-stage'), status=$('.model-status');
 const nodeNames=(config.partial||config.relativeScale)?Object.values(config.nodes):['PART_CAP','PART_ENERGY','PART_ATTACK','PART_SHAFT','PART_TIP'];
 let active=nodeNames.indexOf(config.nodes[initialPart]), amount=0, shown=0, spin=false, isolated=false, groups=[], bases=[], model=null, renderer=null, cam=null, orbit=null, scene=null, env=null, observer=null, stopped=false, raf=0, dirty=true, ready=false, transition=null, lowQuality=false, manualQuality=false, previousFrame=0, request=null;
 const layerSpecs=config.layers||[];
 let layerGroups=[],layerBases=[],layerAmount=0,layerShown=0,layerTransition=null,layerSelected='all';
 const relativeStatus=()=>layerSpecs.length?'可分层查看':'拖动旋转 · 滚轮缩放';
 function layerTarget(){const i=layerSpecs.findIndex(x=>x.name===layerSelected);return i>=0&&layerGroups[i]?new THREE.Box3().setFromObject(layerGroups[i]).getCenter(new THREE.Vector3()):new THREE.Vector3();}
 function centerLayer(){if(!cam||!orbit)return;const target=layerTarget(),delta=target.clone().sub(orbit.target);cam.position.add(delta);orbit.target.copy(target);orbit.update();}
 function setLayerPick(name,notify=true){if(!layerSpecs.length||!ready)return;if(name!=='all'&&!layerSpecs.some(x=>x.name===name))return;if(notify&&active<0){const id=Object.keys(config.nodes)[0];select(id);onSelect(id);}layerSelected=name;layerGroups.forEach((g,i)=>g.visible=name==='all'||layerSpecs[i].name===name);root.querySelectorAll('[data-model-layer]').forEach(b=>{const on=b.dataset.modelLayer===name;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});if(active>=0)status.textContent=name==='all'?relativeStatus():layerSpecs.find(x=>x.name===name).label+' · 外形候选 · 0.1 mm目标待实测';centerLayer();if(cam&&orbit){const d=name==='all'?(layerAmount>0?5.45:4):3.65;const delta=cam.position.clone().sub(orbit.target).setLength(d);cam.position.copy(orbit.target).add(delta);orbit.update();}invalidate();}
 function placeLayers(v){if(!layerSpecs.length)return;layerShown=v;layerGroups.forEach((g,i)=>{g.position.copy(layerBases[i]);g.position.y+=layerSpecs[i].offset*v;});if(layerSelected!=='all')centerLayer();}
 function setLayerAmount(v){if(!layerSpecs.length||!ready)return;if(active<0){const id=Object.keys(config.nodes)[0];select(id);onSelect(id);}layerAmount=Number(v)/100;$('.model-layer-range').value=v;$('.model-layer-explode').textContent=layerAmount?(layerSpecs.length===2?'合拢双件':'合拢三层'):(layerSpecs.length===2?'拆分双件':'拆分三层');if(layerSelected!=='all')setLayerPick('all',false);if(cam&&layerAmount>0&&cam.position.distanceTo(orbit.target)<5.35){const v=cam.position.clone().sub(orbit.target).setLength(5.45);cam.position.copy(orbit.target).add(v);orbit.update();}if(lowQuality){placeLayers(layerAmount);layerTransition=null;}else layerTransition={from:layerShown,start:performance.now()};invalidate();}
 const disposeObject=obj=>obj?.traverse(o=>{if(o.isMesh){o.geometry?.dispose();for(const m of [].concat(o.material||[])){for(const val of Object.values(m)){if(val?.isTexture)val.dispose()}m.dispose()}}});
 const buttons=Array.from(root.querySelectorAll('[data-model-control]'));
 const paintDistance=v=>{const meter=$('.distance-val');if(meter)meter.textContent=Number(v)+'%'};
 const enable=v=>buttons.forEach(b=>b.disabled=!v||(config.singlePart&&b.matches('.model-explode,.model-range,.model-isolate')));
 const invalidate=()=>{dirty=true;if(ready&&!stopped&&!raf)raf=requestAnimationFrame(frame)};
 // Fit proposed revision in every selected view using its actual transformed bounds.
 function frameRevision(dir,v=amount){
  if(!config.autoFrameRevision||!model||!groups.length||!cam||!orbit)return;
  model.updateMatrixWorld(true);const box=new THREE.Box3(),boxes=[],parentScale=new THREE.Vector3();model.getWorldScale(parentScale);
  groups.forEach((g,i)=>{if(isolated&&active>=0&&i!==active)return;const b=new THREE.Box3().setFromObject(g);
   const next=bases[i].y+(config.explodeOffsets?.[i]??((2-i)*.83))*v;
   b.translate(new THREE.Vector3(0,(next-g.position.y)*parentScale.y,0));boxes.push(b);box.union(b)});
  if(box.isEmpty())return;
  const center=box.getCenter(new THREE.Vector3()),d=dir.clone().normalize();
  const right=new THREE.Vector3().crossVectors(cam.up,d);if(right.lengthSq()<1e-10)right.set(1,0,0);else right.normalize();
  const up=new THREE.Vector3().crossVectors(d,right).normalize(),t=Math.tan(THREE.MathUtils.degToRad(cam.fov/2)),h=t*cam.aspect;
  let dist=1.6;for(const bound of boxes)for(const x of [bound.min.x,bound.max.x])for(const y of [bound.min.y,bound.max.y])for(const z of [bound.min.z,bound.max.z]){
   const q=new THREE.Vector3(x,y,z).sub(center);
   dist=Math.max(dist,q.dot(d)+1.09*Math.max(Math.abs(q.dot(right))/h,Math.abs(q.dot(up))/t)+.06);
  }
  orbit.maxDistance=Math.max(12,dist*1.4);orbit.target.copy(center);cam.position.copy(center).addScaledVector(d,dist);orbit.update();invalidate();
 }
 const resize=()=>{if(!renderer||!cam||!stage.clientWidth||!stage.clientHeight)return;renderer.setSize(stage.clientWidth,stage.clientHeight,false);const prevAspect=cam.aspect;cam.aspect=stage.clientWidth/stage.clientHeight;cam.updateProjectionMatrix();if(config.autoFrameRevision&&ready&&Math.abs(prevAspect-cam.aspect)>1e-3)frameRevision(cam.position.clone().sub(orbit.target));invalidate()};
 const place=v=>{shown=v;groups.forEach((g,i)=>{g.position.copy(bases[i]);g.position.y+=(config.explodeOffsets?.[i]??((2-i)*.83))*shown})};
 function quality(low,manual=false){
  if(manual)manualQuality=true;
  lowQuality=low;renderer.setPixelRatio(low ? .65 : 1);renderer.transmissionResolutionScale=low ? .30 : .5;
  $('.model-quality').textContent=low?'切换高清':'切换流畅';$('.model-quality').setAttribute('aria-pressed',String(low));
  status.textContent=(config.partial||config.relativeScale)?relativeStatus():low?'拖动旋转 · 滚轮缩放':'拖动旋转 · 滚轮缩放';
  if(low&&transition){place(amount);transition=null}if(low&&layerTransition){placeLayers(layerAmount);layerTransition=null}resize();invalidate();
 }
 function frame(now){
  raf=0;if(stopped||!ready)return;
  const gap=previousFrame?now-previousFrame:0, animating=!!transition||!!layerTransition;
  if(transition){const t=Math.min(1,(now-transition.start)/320);place(transition.from+(amount-transition.from)*(1-(1-t)**3));if(t===1)transition=null;dirty=true}
  if(layerTransition){const t=Math.min(1,(now-layerTransition.start)/320);placeLayers(layerTransition.from+(layerAmount-layerTransition.from)*(1-(1-t)**3));if(t===1)layerTransition=null;dirty=true}
  if(spin){model.rotation.y+=Math.min(gap||16,100)*.00070;dirty=true}
  if(dirty){dirty=false;const before=performance.now();try{renderer.render(scene,cam)}catch(e){console.error(e);fail();return}const elapsed=performance.now()-before;
   if(!manualQuality&&!lowQuality&&(elapsed>350||((animating||spin)&&gap>300)))quality(true);
  }
  previousFrame=now;
  if((dirty||transition||layerTransition||spin)&&!raf&&!stopped)raf=requestAnimationFrame(frame);
  if(!raf)previousFrame=0;
 }
 function select(partId){active=nodeNames.indexOf(config.nodes[partId]);if((config.partial||config.relativeScale)&&ready){$('.model-isolate').disabled=active<0||config.singlePart;status.textContent=active<0&&partId?'该部件三维待建 · 可继续查看实物档案':'拖动旋转 · 滚轮缩放';if(config.singlePart&&active>=0)status.textContent=relativeStatus();if(active<0){if(layerSpecs.length)setLayerPick('all',false);isolated=false;$('.model-isolate').textContent='单独查看';}if(cam&&orbit){const target=isolated&&active>=0?new THREE.Box3().setFromObject(groups[active]).getCenter(new THREE.Vector3()):new THREE.Vector3();const delta=target.clone().sub(orbit.target);cam.position.add(delta);orbit.target.copy(target);orbit.update();}}groups.forEach((g,i)=>g.visible=!isolated||i===active||active<0);if(config.autoFrameRevision&&ready&&cam&&orbit)frameRevision(cam.position.clone().sub(orbit.target));invalidate();}
 function setAmount(v){paintDistance(v);amount=Number(v)/100;$('.model-range').value=v;$('.model-explode').textContent=amount?'合拢':'拆解';if(isolated){isolated=false;$('.model-isolate').textContent='单独查看';select(Object.keys(config.nodes).find(k=>config.nodes[k]===nodeNames[active]));}if(config.autoFrameRevision&&cam&&orbit){const dir=cam.position.clone().sub(orbit.target).normalize();if(amount&&Math.abs(dir.y)>.8){dir.y=.35;dir.normalize()}frameRevision(dir,amount)}else if(config.plates&&cam&&orbit){const dir=cam.position.clone().sub(orbit.target).normalize();if(amount&&Math.abs(dir.y)>.5){dir.y=.29;dir.normalize()}orbit.target.set(0,-.14*amount,0);cam.position.copy(orbit.target).addScaledVector(dir,Math.max(4,3.75/Math.min(1,cam.aspect))+.98*amount);orbit.update()}else if(cam&&amount>0&&cam.position.length()<6.5){cam.position.setLength(6.8);orbit.update()}if(lowQuality){place(amount);transition=null}else{transition={from:shown,start:performance.now()}}invalidate();}
 function view(which){if(!cam||!orbit)return;if(config.autoFrameRevision){frameRevision(new THREE.Vector3(...{top:[0,1,.01],side:[1,.05,0],bottom:[0,-1,.01],perspective:[.65,.8,.65]}[which]));return;}let d=layerSpecs.length&&layerSelected!=='all'?3.65:amount>0?6.7:layerAmount>0?5.45:4;if(config.plates)d=Math.max(4,3.75/Math.min(1,cam.aspect))+.98*amount;let target=layerSpecs.length&&layerSelected!=='all'?layerTarget():(config.partial||config.relativeScale)&&isolated&&active>=0?new THREE.Box3().setFromObject(groups[active]).getCenter(new THREE.Vector3()):new THREE.Vector3();cam.position.set(...{top:[0,d,.01],side:[d,.05,0],bottom:[0,-d,.01],perspective:[d*.65,d*.52,d*.65]}[which]).add(target);orbit.target.copy(target);orbit.update();invalidate();}

 const transfer = new AbortController();
 async function loadDisplay(url,readyFn,progress,errorFn){
   try{
     const r=await fetch(url,{signal:transfer.signal,credentials:'omit'});
     if(!r.ok)throw new Error('Model not available');
     let raw=await r.arrayBuffer();
     if(stopped)return;
     if(new DataView(raw).getUint16(0)===0x1f8b){
       const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
       raw=await new Response(stream).arrayBuffer();
     }
     if(stopped)return;
     const header=new DataView(raw);
     if(header.getUint32(0,true)!==0x46546c67||header.getUint32(4,true)!==2||header.getUint32(8,true)!==raw.byteLength)throw new Error('Invalid GLB');
     const sceneData=await new GLTFLoader().parseAsync(raw,'');
     readyFn(sceneData);
   }catch(e){if(!stopped)errorFn(e)}
 }
 function dispose(){if(stopped)return;stopped=true;transfer.abort();ready=false;cancelAnimationFrame(raf);observer?.disconnect();orbit?.dispose();disposeObject(model);env?.dispose();renderer?.dispose();renderer?.forceContextLoss();renderer?.domElement?.remove();}
 function fail(){if(stopped)return;root.dispatchEvent(new Event('fallback'));dispose();status.textContent=(config.partial||config.relativeScale)?'暂用预览图':'暂用预览图';$('.model-preview').hidden=false;$('.model-load').hidden=false;$('.model-load').disabled=false;$('.model-load').textContent='重试三维';enable(false);if(config.plates)root.dispatchEvent(new Event('assembly-fallback'));}
 enable(false);if(!config.plates){paintDistance(0);$('.model-range').value=0;$('.model-explode').textContent='拆解';}$('.model-spin').textContent='旋转';$('.model-isolate').textContent='单独查看';$('.model-quality').textContent='切换流畅';$('.model-quality').setAttribute('aria-pressed','false');status.textContent='3D 加载中…';
 if(!config.plates)$('.model-range').oninput=e=>setAmount(e.target.value);
 if(!config.plates)$('.model-explode').onclick=()=>setAmount(amount?0:100);
 if(layerSpecs.length){$('.model-layer-range').value=0;$('.model-layer-explode').textContent=layerSpecs.length===2?'拆分双件':'拆分三层';$('.model-layer-range').oninput=e=>setLayerAmount(e.target.value);$('.model-layer-explode').onclick=()=>setLayerAmount(layerAmount?0:100);root.querySelectorAll('[data-model-layer]').forEach(b=>b.onclick=()=>setLayerPick(b.dataset.modelLayer));}
 $('.model-spin').onclick=()=>{spin=!spin;$('.model-spin').textContent=spin?'停止旋转':'旋转';invalidate();};
 $('.model-isolate').onclick=()=>{if(active<0)return;isolated=!isolated;$('.model-isolate').textContent=isolated?'显示全部':'单独查看';groups.forEach((g,i)=>g.visible=!isolated||i===active);if((config.partial||config.relativeScale)&&cam&&orbit){const target=isolated?new THREE.Box3().setFromObject(groups[active]).getCenter(new THREE.Vector3()):new THREE.Vector3();const delta=target.clone().sub(orbit.target);cam.position.add(delta);orbit.target.copy(target);orbit.update();}if(config.autoFrameRevision&&ready&&cam&&orbit)frameRevision(cam.position.clone().sub(orbit.target));invalidate();};
 root.querySelectorAll('[data-model-view]').forEach(b=>b.onclick=()=>view(b.dataset.modelView));
 const resetAssembly=()=>{setAmount(0);transition=null;shown=0;if(layerSpecs.length){setLayerPick('all',false);setLayerAmount(0);layerTransition=null;placeLayers(0);}groups.forEach((g,i)=>{g.position.copy(bases[i]);g.visible=true});spin=false;isolated=false;$('.model-spin').textContent='旋转';$('.model-isolate').textContent='单独查看';model.rotation.y=0;view('perspective');invalidate();};
 if(!config.plates)$('.model-reset').onclick=resetAssembly;
 $('.model-quality').onclick=()=>quality(!lowQuality,true);
 try {
  renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(1);renderer.transmissionResolutionScale=.5;renderer.setSize(stage.clientWidth,stage.clientHeight,false);renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.68;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setClearColor(0x000000,0);stage.append(renderer.domElement);renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();if(!stopped)fail()});
  scene=new THREE.Scene();const pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();env=pmrem.fromScene(room,.035);scene.environment=env.texture;scene.environmentIntensity=.56;room.dispose();pmrem.dispose();
  cam=new THREE.PerspectiveCamera(40,stage.clientWidth/stage.clientHeight,.05,100);orbit=new OrbitControls(cam,renderer.domElement);orbit.enableDamping=false;orbit.addEventListener('change',invalidate);orbit.minDistance=1.5;orbit.maxDistance=12;orbit.enablePan=true;
  scene.add(new THREE.HemisphereLight(0xcbe6d7,0x26402a,.5));const light=new THREE.DirectionalLight(0xfff6d9,1);light.position.set(3,5,4);scene.add(light);const rim=new THREE.DirectionalLight(0x7dffb0,.65);rim.position.set(-3,2,-3);scene.add(rim);
  request=loadDisplay(config.glb,gltf=>{
   if(stopped){disposeObject(gltf.scene);return;}
   model=gltf.scene;
   if(config.autoFrameRevision){const cap=model.getObjectByName('PART_CAP');cap?.traverse(o=>{if(!o.isMesh)return;for(const m of [].concat(o.material||[])){if(m?.map&&m.name.includes('实物图案')){m.roughness=.78;m.metalness=0;m.envMapIntensity=.25;}}});}
   groups=nodeNames.map(n=>model.getObjectByName(n));if(groups.some(g=>!g)){fail();return;}if(config.partial||config.relativeScale){const box=new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3());const k=2.45/Math.max(size.x,size.y,size.z);model.scale.setScalar(k);if(config.relativeScale)model.position.copy(box.getCenter(new THREE.Vector3()).multiplyScalar(-k));}
   scene.add(model);bases=groups.map(g=>g.position.clone());layerGroups=layerSpecs.map(x=>model.getObjectByName(x.name));if(layerGroups.some(x=>!x)){fail();return;}layerBases=layerGroups.map(x=>x.position.clone());groups.forEach((g,i)=>g.traverse(o=>{if(o.isMesh)o.userData.partIndex=i}));$('.model-preview').hidden=true;$('.model-load').hidden=true;status.textContent=(config.partial||config.relativeScale)?relativeStatus():'拖动旋转 · 滚轮缩放';ready=true;enable(true);view('perspective');
   if(config.plates){
    $('.assembly-plates').hidden=true;
    $('.model-range').oninput=e=>setAmount(e.target.value);
    $('.model-explode').onclick=()=>setAmount(amount?0:100);
    $('.model-reset').onclick=resetAssembly;
    setAmount(+$('.model-range').value);place(amount);transition=null;
   }
   const raycaster=new THREE.Raycaster(),mouse=new THREE.Vector2();let start=null;
   renderer.domElement.addEventListener('pointerdown',e=>start=[e.clientX,e.clientY]);
   renderer.domElement.addEventListener('pointerup',e=>{if(!start||Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return;const b=renderer.domElement.getBoundingClientRect();mouse.set((e.clientX-b.left)/b.width*2-1,-(e.clientY-b.top)/b.height*2+1);raycaster.setFromCamera(mouse,cam);const hit=raycaster.intersectObject(model,true).find(h=>h.object.userData.partIndex!==undefined&&groups[h.object.userData.partIndex].visible);if(hit){const id=Object.keys(config.nodes).find(k=>config.nodes[k]===nodeNames[hit.object.userData.partIndex]);if(id){select(id);onSelect(id);}}});
   invalidate();root.dispatchEvent(new Event('viewready'));
  },undefined,fail);
  observer=new ResizeObserver(()=>{if(!stopped)resize()});observer.observe(stage);
 } catch(e){console.error(e);fail();}
 return {select,dispose};
}
