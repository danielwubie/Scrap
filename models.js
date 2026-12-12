"use strict";

const DiveModels = (() => {
  const specs = {
    shopkeeper: ["_old_man.glb", undefined, undefined, undefined, "idle"],
    boat: ["low_poly_boat.glb", 0, -1],
    plane: ["plane.glb", 2, 1],
    character: ["character.glb", 2, 1, undefined, "Armature|Armature|mixamo.com|Layer0.001"],
    clown: ["clown_fish_low_poly_animated.glb", 2, 1],
    fish: ["fish_-_low_poly_-_rigged_-_animated.glb", 2, 1],
    shark: ["lowpoly_shark.glb", 0, -1],
    spear: ["low_poly_spear.glb", "spear", 1],
    speargun: ["speargun.glb", 2, 1],
    barrel: ["lp_barrel_low_poly_cartoon_pack.glb", null, 1, 1],
    scrap: ["scraps.glb"],
    scrap2: ["scrab2.glb"],
    flashlight: ["3d_flashlight_model__simple_and_functional.glb", 0, 1]
  };
  const identity = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const multiply = (a,b) => b.map((_,i) => {
    const row=i%4, col=i-row;
    return a[row]*b[col]+a[row+4]*b[col+1]+a[row+8]*b[col+2]+a[row+12]*b[col+3];
  });
  const point = (m,[x,y,z]) => [
    m[0]*x+m[4]*y+m[8]*z+m[12],
    m[1]*x+m[5]*y+m[9]*z+m[13],
    m[2]*x+m[6]*y+m[10]*z+m[14]
  ];

  function transform(node) {
    if (node.matrix) return node.matrix;
    const [x,y,z,w]=node.rotation || [0,0,0,1], [a,b,c]=node.scale || [1,1,1];
    const [u,v,t]=node.translation || [0,0,0];
    return [
      a*(1-2*y*y-2*z*z), a*2*(x*y+z*w), a*2*(x*z-y*w), 0,
      b*2*(x*y-z*w), b*(1-2*x*x-2*z*z), b*2*(y*z+x*w), 0,
      c*2*(x*z+y*w), c*2*(y*z-x*w), c*(1-2*x*x-2*y*y), 0,
      u,v,t,1
    ];
  }

  async function decode(buffer, [name, axis, sign, onlyMesh, poseName]) {
    const header=new DataView(buffer);
    if (header.getUint32(0,true)!==0x46546c67 || header.getUint32(4,true)!==2) throw Error("Invalid GLB: "+name);
    const jsonLength=header.getUint32(12,true);
    const gltf=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,jsonLength)));
    const bin=new DataView(buffer,28+jsonLength);
    const elementSize={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
    const components={5121:[1,"getUint8"],5123:[2,"getUint16"],5125:[4,"getUint32"],5126:[4,"getFloat32"]};
    function accessor(index) {
      const a=gltf.accessors[index], view=gltf.bufferViews[a.bufferView];
      const [bytes,method]=components[a.componentType], count=elementSize[a.type];
      const stride=view.byteStride || bytes*count, offset=(view.byteOffset||0)+(a.byteOffset||0);
      return Array.from({length:a.count},(_,i) => Array.from({length:count},(_,j) => {
        const n=bin[method](offset+i*stride+j*bytes,true);
        return a.normalized && a.componentType!==5126 ? n/(2**(bytes*8)-1) : n;
      }));
    }
    const pose=gltf.animations?.find(animation => animation.name===poseName);
    const posedNodes=new Map();
    for (const {target,sampler} of pose?.channels ?? []) {
      if (!["translation","rotation","scale"].includes(target.path)) continue;
      const {output,interpolation}=pose.samplers[sampler];
      const frame=accessor(output)[interpolation==="CUBICSPLINE" ? 1 : 0];
      const node=posedNodes.get(target.node) ?? {...gltf.nodes[target.node]};
      node[target.path]=frame;
      posedNodes.set(target.node,node);
    }
    const mainAnimation=name==="plane.glb" ? gltf.animations?.find(animation=>animation.name==="Main") : undefined;
    const propellerTrack=mainAnimation?.channels.find(channel=>channel.target.path==="rotation");
    const propellerNode=propellerTrack?.target.node;
    const globals=[], propellerNodes=new Set();
    function visit(index,parent,inPropeller=false) {
      const node=posedNodes.get(index) ?? gltf.nodes[index];
      const matrix=multiply(parent,transform(node));
      globals[index]=matrix;
      const isPropeller=inPropeller || index===propellerNode;
      if (isPropeller) propellerNodes.add(index);
      for (const child of node.children || []) visit(child,matrix,isPropeller);
    }
    for (const root of gltf.scenes[gltf.scene||0].nodes) visit(root,identity);

    const textures=await Promise.all((gltf.images||[]).map(async image => {
      const view=gltf.bufferViews[image.bufferView], bytes=new Uint8Array(buffer,bin.byteOffset+(view.byteOffset||0),view.byteLength);
      const bitmap=await createImageBitmap(new Blob([bytes],{type:image.mimeType}));
      const canvas=document.createElement("canvas");
      canvas.width=bitmap.width; canvas.height=bitmap.height;
      const ctx=canvas.getContext("2d");
      ctx.drawImage(bitmap,0,0);
      bitmap.close();
      return ctx.getImageData(0,0,canvas.width,canvas.height);
    }));
    const triangles=[], min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    for (const [index,node] of gltf.nodes.entries()) {
      if (!globals[index] || node.mesh===undefined || (onlyMesh!==undefined && node.mesh!==onlyMesh)) continue;
      const skin=gltf.skins?.[node.skin];
      const bind=skin?.inverseBindMatrices===undefined ? [] : accessor(skin.inverseBindMatrices);
      const joints=skin?.joints.map((id,i) => multiply(globals[id],bind[i]||identity));
      for (const primitive of gltf.meshes[node.mesh].primitives) {
        const attrs=primitive.attributes, positions=accessor(attrs.POSITION);
        const uv=attrs.TEXCOORD_0===undefined ? [] : accessor(attrs.TEXCOORD_0);
        const ids=primitive.indices===undefined ? positions.map((_,i)=>[i]) : accessor(primitive.indices);
        const jointIds=joints && accessor(attrs.JOINTS_0), weights=joints && accessor(attrs.WEIGHTS_0);
        const material=gltf.materials?.[primitive.material]?.pbrMetallicRoughness || {};
        const texIndex=material.baseColorTexture?.index;
        const texture=texIndex===undefined ? undefined : textures[gltf.textures[texIndex].source];
        const factor=material.baseColorFactor||[1,1,1];
        // The character body and gear were exported at a different scale than the shared bind pose.
        const bodyScale=name==="character.glb" && (node.mesh===2 || node.mesh===3) ? .24 : 1;
        const vertices=positions.map((p,i) => {
          let v=point(globals[index],p);
          if (joints) {
            const bindPoint=bodyScale===1 ? p : p.map(coordinate=>coordinate*bodyScale);
            v=[0,0,0];
            for (const [j,w] of weights[i].entries()) {
              if (!w) continue;
              const q=point(joints[jointIds[i][j]],bindPoint);
              for (let k=0;k<3;k++) v[k]+=q[k]*w;
            }
          }
          for(let k=0;k<3;k++) { min[k]=Math.min(min[k],v[k]); max[k]=Math.max(max[k],v[k]); }
          return v;
        });
        for (let i=0;i<ids.length;i+=3) {
          const face=ids.slice(i,i+3).map(([id])=>id);
          let color=factor.slice(0,3).map(n=>n**(1/2.2));
          if (texture && uv.length) {
            const sample=[0,0,0];
            for (const id of face) for (let k=0;k<2;k++) sample[k]+=uv[id][k]/3;
            const x=Math.floor((sample[0]-Math.floor(sample[0]))*texture.width);
            const y=Math.floor((sample[1]-Math.floor(sample[1]))*texture.height);
            color=color.map((n,k)=>n*texture.data[(x+y*texture.width)*4+k]/255);
          }
          triangles.push([face.map(id=>vertices[id]),color,propellerNodes.has(index)]);
        }
      }
    }
    const size=max.map((v,i)=>v-min[i]), center=max.map((v,i)=>(v+min[i])/2);
    if (!triangles.length) throw Error("Empty model: "+name);
    const extent=Math.max(...size), data=[];
    function orient(p) {
      const [x,y,z]=p.map((v,i)=>(v-center[i])/extent);
      if (axis===0) return [-z*sign,y,-x*sign];
      if (axis==="spear") return [.8*x-.6*y,-z,-(.6*x+.8*y)];
      return [x,y,axis===2?-z*sign:z];
    }
    const propellerData=[];
    const pivot=propellerTrack && orient(point(globals[propellerNode],[0,0,0]));
    for (const [face,color,isPropeller] of triangles) {
      const [a,b,c]=face.map(orient);
      const u=b.map((n,i)=>n-a[i]), v=c.map((n,i)=>n-a[i]);
      const normal=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      const length=Math.hypot(...normal)||1;
      const shade=.76+.24*Math.abs((normal[0]*.35+normal[1]*.88+normal[2]*.32)/length);
      const target=isPropeller ? propellerData : data;
      for (const p of [a,b,c]) {
        const position=isPropeller ? p.map((n,i)=>n-pivot[i]) : p;
        target.push(...position,...color.map(n=>n*shade),0);
      }
    }
    const model={data:new Float32Array(data), size};
    if (propellerTrack) {
      const sampler=mainAnimation.samplers[propellerTrack.sampler];
      const times=accessor(sampler.input).flat();
      const angles=accessor(sampler.output).map(([, , z,w])=>2*Math.atan2(z,w));
      model.propeller={data:new Float32Array(propellerData),pivot,times,angles};
    }
    return model;
  }

  const models={};
  async function load(onLoaded) {
    if (location.protocol==="file:") return;
    await Promise.allSettled(Object.entries(specs).map(async ([key,spec]) => {
      try {
        const response=await fetch("asset/"+spec[0]);
        if (!response.ok) throw Error("HTTP "+response.status);
        const model=await decode(await response.arrayBuffer(),spec);
        if (model.propeller) models.planePropeller=model.propeller;
        models[key]=model;
      } catch (error) {
        console.warn("Could not load "+spec[0],error);
      } finally {
        onLoaded?.();
      }
    }));
  }
  return {models,load,count:Object.keys(specs).length};
})();
