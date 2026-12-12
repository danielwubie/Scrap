"use strict";

const Sites = [
  { name: "Breakwater Shoal", type: "Coastal salvage", floor: 9, suit: 0, items: [0, 1, 2, 3, 4] },
  { name: "The Marrow", type: "Abandoned shipwreck", floor: 17, suit: 1, items: [2, 3, 4, 5, 6] },
  { name: "Foundry Nine", type: "Sunken industrial facility", floor: 28, suit: 2, items: [4, 5, 6, 7, 8] },
  { name: "The Quiet Vault", type: "Deep underwater ruins", floor: 43, suit: 3, items: [6, 7, 8, 9, 10] }
];

const Goods = [
  ["Tin can", 12, 1, "Common", "#b3d3bd"],
  ["Steel offcut", 24, 3, "Common", "#8eaebe"],
  ["Copper pipe", 38, 2, "Common", "#e99a69"],
  ["Alternator", 55, 4, "Uncommon", "#b1c2c3"],
  ["Marine battery", 72, 4, "Uncommon", "#f3c879"],
  ["Signal relay", 112, 3, "Uncommon", "#a3daa4"],
  ["Copper wire spool", 145, 3, "Rare", "#f2a676"],
  ["Hydraulic assembly", 230, 5, "Rare", "#c8d3dc"],
  ["Survey instrument", 340, 4, "Rare", "#98e5ed"],
  ["Ceremonial relic", 510, 3, "Exceptional", "#ca9aff"],
  ["Vault compass", 1200, 6, "Unique", "#ffe29b"],
  ["Barrel salvage", 200, 5, "Uncommon", "#e7ae62"],
  ["Waterlogged flashlight", 68, 2, "Uncommon", "#afdae1"]
];

const COMPASS = 10, BARREL = 11, FLASHLIGHT = 12;

const Upgrades = {
  tank: { name: "Oxygen tank", costs: [130, 370, 720], values: [15, 95, 130, 175], unit: " s of oxygen" },
  fins: { name: "Swim fins", costs: [100, 330], values: [3.6, 4.6, 5.7], unit: " m/s cruise speed" },
  suit: { name: "Pressure suit", costs: [180, 470, 900], values: [12, 22, 35, 52], unit: " m depth rating" },
  light: { name: "Dive light", costs: [105, 295], values: [0, 12, 22], unit: " m beam range" },
  bag: { name: "Salvage harness", costs: [120, 340, 620], values: [16, 24, 34, 47], unit: " kg capacity" },
  scanner: { name: "Salvage scanner", costs: [150, 360], values: [0, 24, 48], unit: " m detection range" }
};

const World = (() => {
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const cap = (n, a, b) => Math.max(a, Math.min(b, n));
  const direction = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

  class Mesh {
    data = [];
    tri(a, b, c, color, shade = 1, kind = 0) {
      for (const point of [a, b, c]) this.data.push(...point, color[0] * shade, color[1] * shade, color[2] * shade, kind);
    }
    quad(a, b, c, d, color, shade, kind) {
      this.tri(a, b, c, color, shade, kind);
      this.tri(a, c, d, color, shade, kind);
    }
    box(x, y, z, width, height, depth, hex, yaw = 0, kind = 0) {
      const c = rgb(hex), s = Math.sin(yaw), t = Math.cos(yaw);
      const p = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]
        .map(([a,b,d]) => [x + a * width / 2 * t + d * depth / 2 * s, y + b * height / 2, z - a * width / 2 * s + d * depth / 2 * t]);
      for (const [a,b,d,e,l] of [[0,1,2,3,.72],[4,7,6,5,.91],[0,3,7,4,.82],[1,5,6,2,.67],[3,2,6,7,1],[0,4,5,1,.54]]) {
        this.quad(p[a],p[b],p[d],p[e],c,l,kind);
      }
    }
    gem(x, y, z, w, h, d, hex, angle = 0, kind = 0, sides = 6) {
      const color = rgb(hex);
      const ring = Array.from({length:sides}, (_, i) => {
        const a = i * Math.PI * 2 / sides + angle;
        return [x + Math.cos(a) * w, y, z + Math.sin(a) * d];
      });
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % sides], shade = .68 + .28 * (i % 4) / 3;
        this.tri(p, q, [x, y + h, z], color, shade, kind);
        this.tri(q, p, [x, y - h * .6, z], color, shade * .7, kind);
      });
    }
  }

  function floorAt(site, x, z) {
    const basin = cap((Math.hypot(x * .65, z - 3) - 5) / 29, 0, 1);
    return -3.2 - (Sites[site].floor - 3.2) * basin + .45 * Math.sin(x * .26) * Math.cos(z * .19);
  }

  function make(site) {
    const mesh = new Mesh(), water = new Mesh(), loot = [], fish = [], solids = [];
    let seed = (site + 1) * 19843;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const range = (a,b) => a + (b - a) * random();
    const floor = (x,z) => floorAt(site,x,z);
    const sand = ["#6a9c83","#6e9e86","#76a58d","#638f80","#729f89"].map(rgb);
    for (let x = -88; x < 88; x += 2) for (let z = -94; z < 66; z += 2) {
      const p = [x,floor(x,z),z], q = [x + 2,floor(x + 2,z),z];
      const r = [x + 2,floor(x + 2,z + 2),z + 2], s = [x,floor(x,z + 2),z + 2];
      mesh.quad(p,q,r,s,sand[Math.floor(random()*sand.length)], .93 + random()*.1, 0);
    }
    water.quad([-95,0,-95],[95,0,-95],[95,0,75],[-95,0,75],rgb("#50bed0"),1,2);

    const box = (...args) => mesh.box(...args);
    const solid = (x,y,z,w,h,d,c) => {
      box(x,y,z,w,h,d,c);
      solids.push({x,y,z,w,h,d});
    };
    solid(0,.28,3,9,.65,6,"#8a876e");
    for (let x = -4.25; x <= 4.25; x += .5) box(x,.615,3,.465,.07,5.95,"#acaa87");
    for (const x of [-4.1,4.1]) for (const z of [.45,5.55]) {
      box(x,-1.15,z,.33,4.1,.33,"#405c54");
      box(x,1.1,z,.13,1,.13,"#c4debf");
    }
    for (const x of [-4.1,4.1]) box(x,1.42,3,.11,.11,5.2,"#b1c6a7");
    solid(-2.6,1.17,4.55,2.15,1.12,1.15,"#285950");
    box(-2.6,1.77,4.55,2.35,.12,1.31,"#c3a472");
    mesh.gem(-2.6,1.96,4.55,.13,.12,.13,"#b8ffcc",0,1);
    solid(2.63,1.12,4.6,1.55,.99,1.05,"#5b6b57");
    box(2.61,1.63,4.6,1.68,.08,1.13,"#7dbbb0");
    box(0,.62,.2,2.1,.09,.24,"#e2b876");
    for (const [x,z] of [[0,-6],[5,-18],[-8,-26],[9,-38],[1,-46]]) {
      box(x,floor(x,z)/2,z,.045,-floor(x,z),.045,"#b7a466");
      mesh.gem(x,.09,z,.43,.26,.43,"#eca45f",0,1);
    }

    for (let i = 0; i < 340; i++) {
      const x = range(-61,61), z = range(-76,28), y = floor(x,z), size = range(.14,1.8);
      if (i % 3 === 0) {
        mesh.gem(x,y + size*.05,z,size,size*.55,size*.74,i%2 ? "#597e76" : "#466f68",range(0,6));
      } else {
        const height = range(.48,2.5), color = rgb(i%4 ? "#2e8063" : "#a97968");
        for (let j = 0; j < 5; j++) {
          const sway = range(-.65,.65), spread = range(-.4,.4);
          mesh.quad([x-.08,y,z],[x+.1,y,z],[x+spread+.12,y+height*.56,z+sway*.45],[x+spread-.10,y+height*.56,z+sway*.45],color,.7,3);
          mesh.tri([x+spread-.10,y+height*.56,z+sway*.45],[x+spread+.12,y+height*.56,z+sway*.45],[x+spread*2,y+height*range(.65,1.15),z+sway],color,1,3);
        }
      }
    }

    function wreck(x,z,scale) {
      const y = floor(x,z);
      solid(x,y+.82*scale,z,4.2*scale,1.5*scale,9.2*scale,"#74534b");
      mesh.gem(x,y+1.15*scale,z-4.3*scale,2.1*scale,.45*scale,2.65*scale,"#825b4c",0,0,4);
      box(x,y+1.58*scale,z,4.3*scale,.22*scale,9.3*scale,"#789487");
      solid(x,y+2.35*scale,z+.8*scale,2.9*scale,1.5*scale,2.7*scale,"#adb6a7");
      box(x,y+2.56*scale,z-.57*scale,2.44*scale,.52*scale,.09,"#244d56");
      box(x,y+3.08*scale,z+.85*scale,3.32*scale,.14*scale,3.05*scale,"#4c6f65");
      box(x+.8*scale,y+3.66*scale,z+.9*scale,.13*scale,1.25*scale,.12*scale,"#a4a08d");
      for (const side of [-1,1]) for (let i = -3; i <= 3; i++) {
        box(x+side*2.18*scale,y+1.9*scale,z+i*scale,.07,.65*scale,.07,"#9aa995");
      }
    }

    function container(x,z,color) {
      const y = floor(x,z);
      solid(x,y+.99,z,3,2,5.4,color);
      for (let n = -2.4; n < 2.6; n += .36) for (const side of [-1,1]) {
        box(x+side*1.51,y+1,z+n,.07,1.8,.1,"#8b8772");
      }
    }

    if (site <= 1) wreck(site ? -4 : -5,site ? -32 : -20,site ? 1.95 : 1);
    if (site === 0) {
      const y = floor(6,-15);
      solid(6,y+.42,-15,2.15,.82,3.95,"#79604e");
      box(6,y+1,-14.8,1.8,.65,1.9,"#778e81");
      box(6,y+1.02,-15.77,1.56,.39,.06,"#295960");
      for (const x of [4.9,7.1]) for (const z of [-16.2,-13.8]) mesh.gem(x,y+.33,z,.3,.32,.53,"#223d3e");
      container(9,-25,"#765e51");
    }
    if (site === 1) container(6,-29,"#71664f");
    if (site === 2) {
      for (const x of [-7,0,7]) for (const z of [-30,-41]) {
        const y = floor(x,z);
        solid(x,y+2.1,z,1.1,4.2,1.1,"#766958");
        box(x,y+4.2,z,3,.35,3,"#a68e68");
      }
      box(0,floor(0,-32)+4,-35,15,.45,2.2,"#938675");
      container(-6,-24,"#76644b");
      container(5,-34,"#5b7770");
    }
    if (site === 3) {
      for (const x of [-5,5]) for (const z of [-29,-34,-39,-44]) {
        const y = floor(x,z);
        solid(x,y+2.5,z,1.55,5,1.55,"#71887d");
        box(x,y+4.9,z,2.1,.43,2.1,"#93a89a");
      }
      box(0,floor(0,-44)+5,-44,12,.75,1.9,"#8fa397");
      solid(0,floor(0,-45)+.45,-45,3.5,.9,2.4,"#899c8c");
    }

    const types = Sites[site].items.filter(type => type !== COMPASS);
    function clearLootSpot(x,z) {
      const blocked=solids.some(s=>Math.abs(x-s.x)<s.w/2+1 && Math.abs(z-s.z)<s.d/2+1);
      return !blocked && !loot.some(item=>Math.hypot(x-item.x,z-item.z)<2.6);
    }
    function place(type,id,bounds=[-32,32,-54,-10]) {
      const [minX,maxX,minZ,maxZ]=bounds;
      for (let attempt=0;attempt<120;attempt++) {
        const x=range(minX,maxX);
        const z=range(minZ,maxZ);
        const y=floor(x,z)+(type===BARREL?.65:.38);
        if (!clearLootSpot(x,z)) continue;
        loot.push({x,y,z,type,id});
        return true;
      }
      return false;
    }
    function respawnLoot(item,maxDepth) {
      for (let attempt=0;attempt<120;attempt++) {
        const x=-68+Math.random()*136, z=-77+Math.random()*130;
        const y=floor(x,z)+(item.type===BARREL?.65:.38);
        if (y < -maxDepth || !clearLootSpot(x,z)) continue;
        Object.assign(item,{x,y,z,taken:false,respawnAt:undefined});
        return true;
      }
      return false;
    }
    place(types[0],0,[-8,-2,-13,-6]);
    place(types[1],1,[2,8,-13,-6]);
    if (site===3) loot.push({x:0,y:floor(0,-45)+1.22,z:-45,type:COMPASS,id:18});
    place(BARREL,19,[-5,5,-13,-6]);
    place(FLASHLIGHT,22,[-5,5,-13,-6]);
    for (let id=2;id<18;id++) {
      const x=-32+(id-2)%4*16, z=-54+Math.floor((id-2)/4)*11;
      const type=types[id%types.length];
      if (!place(type,id,[x+1,x+15,z+1,z+10])) place(type,id);
    }
    place(BARREL,20,[-33,-23,-48,-34]);
    place(BARREL,21,[23,33,-48,-34]);
    place(FLASHLIGHT,23,[-5,5,9,15]);

    // Continue the salvage field along both sides of the dock and into the water behind it.
    const stationZones = [
      [-13,-7,-10,-3], [7,13,-10,-3],
      [-24,-16,-5,5], [16,24,-5,5],
      [-14,-7,9,16], [7,14,9,16],
      [-6,0,10,16], [0,6,10,16],
      [-25,-15,17,27], [15,25,17,27],
      [-12,-3,19,29], [3,12,19,29]
    ];
    stationZones.forEach((bounds,index)=>{
      place(types[index%types.length],24+index,bounds);
    });
    for (let i = 0; i < 38; i++) {
      const x = range(-31,31), z = range(-57,4);
      fish.push({x,z,y:Math.min(-.8,floor(x,z)+range(1.5,5.5)), phase:range(0,6.28), size:range(.32,.65), model:i%3===0?"clown":"fish"});
    }
    const terminals = [
      {x:-2.6,y:2.02,z:4.55,label:"Scrap dealer",action:"dealer"},
      {x:2.63,y:1.84,z:4.6,label:"Expedition console",action:"chart"}
    ];
    const sharkZ=site===0?-30:-35, sharkY=floor(7,sharkZ)+3.6;
    const sharkHealth=12;
    const shark={x:7,y:sharkY,z:sharkZ,homeY:sharkY,homeZ:sharkZ,yaw:0,health:sharkHealth,maxHealth:sharkHealth,alert:false,spottedPlayer:false,biteAt:0,retreatUntil:0,attackUntil:0,exitBearing:0,exitSpeed:0,attackGoal:null,bloodBursts:[],diedAt:-Infinity};
    const planeWreck=site===0 ? {x:8,y:floor(8,-12)+1.15,z:-12,pitch:-.10} : null;
    return {mesh,water,loot,fish,solids,terminals,shark,planeWreck,respawnLoot,floor};
  }

  function renderer(canvas) {
    const gl = canvas.getContext("webgl", {alpha:false, antialias:true});
    if (!gl) throw new Error("WebGL is unavailable in this browser.");
    const vertex = `
      precision mediump float;
      attribute vec3 point, tint;
      attribute float kind;
      uniform vec3 eye, right, up, forward;
      uniform vec2 scale;
      uniform float time;
      uniform vec3 modelOrigin;
      uniform mat3 modelBasis;
      uniform vec4 modelParams;
      varying vec3 p,c;
      varying float k;
      void main(){
        p=point; c=tint; k=kind;
        if(modelParams.x>0.){
          p.x+=sin(time*modelParams.z+modelParams.w-point.z*8.)*modelParams.y*smoothstep(-.18,.5,point.z);
          p=modelOrigin+modelBasis*(p*modelParams.x);
        }else if(kind>2.5 && kind<3.5) p.x+=sin(time*1.35+point.z*.5+point.y)*.12;
        vec3 v=p-eye;
        float d=dot(v,forward);
        gl_Position=vec4(dot(v,right)*scale.x,dot(v,up)*scale.y,1.0008*d-.16,d);
      }`;
    const fragment = `
      precision mediump float;
      uniform vec3 eye, forward, fog;
      uniform float time, lamp, held, scanGlow;
      uniform sampler2D oceanTexture;
      varying vec3 p,c;
      varying float k;
      void main(){
        if(eye.y>=0. && p.y< -2.) discard;
        vec3 v=p-eye;
        float d=length(v);
        float waterDepth=max(0.,-p.y);
        float wave=sin(p.x*1.8+p.z*1.1+time*.8)+sin(p.x*1.1-p.z*1.7-time*.6);
        float caustic=pow(max(0.,wave*.5),5.)*exp(-waterDepth*.034);
        float rays=pow(max(0.,sin(p.x*.42+p.z*.2-p.y*.24+time*.29)),13.);
        vec3 shade=c;
        if(p.y<0.) shade=c*vec3(.46,.74,.78)*(1.+caustic*.45)+vec3(.015,.075,.09)*rays;
        if(k>.5 && k<1.5) shade=mix(shade,c,.59);
        float beam=lamp>0. ? smoothstep(.93,.993,dot(normalize(v),forward))*max(0.,1.-d/max(1.,lamp)) : 0.;
        shade=mix(shade,c*1.25,beam*.8);
        float density=eye.y<0. ? .055+min(.026,-eye.y*.00065) : .020;
        vec3 result=mix(fog,shade,exp(-d*density*(1.-beam*.43)));
        if(eye.y>=0. && p.y<0.) result=mix(result,fog,smoothstep(0.,2.,waterDepth));
        if(held>.5){
          gl_FragColor=vec4(c*.82+vec3(.025,.065,.064),1.);
        }else if(k>1.5 && k<2.5){
          float glint=pow(max(0.,dot(normalize(v),normalize(vec3(.22,.65,-.55)))),18.);
          vec2 uv=p.xz*.085+vec2(.012,-.008)*time;
          vec3 surface=texture2D(oceanTexture,uv).rgb;
          surface=mix(surface,vec3(.63,.88,.86),glint*.32);
          gl_FragColor=vec4(mix(fog,surface,exp(-d*.032)),eye.y<0.?.59:.84);
        }else if(k>6.5) gl_FragColor=vec4(c,1.);
        else gl_FragColor=vec4(mix(result,vec3(.29,1.,.79),scanGlow),1.);
      }`;
    const skyVert = `
      precision mediump float;
      attribute vec2 corner;
      varying vec2 uv;
      void main(){uv=corner;gl_Position=vec4(corner,0.,1.);}
    `;
    const skyFrag = `
      precision mediump float;
      varying vec2 uv;
      uniform vec3 forward,right,up,fog;
      uniform vec2 scale;
      uniform float wet,time;
      void main(){
        vec3 dir=normalize(forward+right*uv.x/scale.x+up*uv.y/scale.y);
        vec3 sun=normalize(vec3(.22,.68,-.56));
        float facing=max(0.,dot(dir,sun));
        vec3 color;
        if(wet>.5){
          float light=pow(facing,5.)*.5+max(0.,dir.y)*.25;
          float streak=pow(max(0.,sin(dir.x*31.+dir.z*15.+time*.19)),9.);
          color=fog+vec3(.018,.19,.195)*light+vec3(.023,.12,.111)*light*streak;
        }else{
          float lift=smoothstep(-.06,.75,dir.y);
          color=mix(vec3(.47,.74,.72),vec3(.061,.36,.47),lift);
          if(dir.y<-.015)color=mix(vec3(.035,.26,.33),vec3(.34,.64,.65),exp(dir.y*23.));
          color+=vec3(.94,.75,.49)*(pow(facing,28.)*.28+smoothstep(.998,.9997,facing)*.65);
        }
        gl_FragColor=vec4(color,1.);
      }`;
    function program(vs, fs) {
      const result = gl.createProgram();
      for (const [kind, source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]) {
        const shader = gl.createShader(kind);
        gl.shaderSource(shader,source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(result,shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(result);
      if (!gl.getProgramParameter(result,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
      const uniforms = Object.fromEntries(["forward","right","up","fog","scale","time","wet","eye","lamp","modelOrigin","modelBasis","modelParams","held","scanGlow"].map(key => [key,gl.getUniformLocation(result,key)]));
      return {result,uniforms};
    }
    const scene = program(vertex,fragment), sky = program(skyVert,skyFrag);
    const oceanTexture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,oceanTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([18,105,122,255]));
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.useProgram(scene.result);
    gl.uniform1i(gl.getUniformLocation(scene.result,"oceanTexture"),0);
    const oceanImage=new Image();
    oceanImage.src="asset/ocean-low-poly.png";
    const textureReady=oceanImage.decode().then(() => {
      // WebGL 1 requires power-of-two textures for mipmaps and wrapping.
      const tile=document.createElement("canvas");
      tile.width=tile.height=1024;
      tile.getContext("2d").drawImage(oceanImage,0,0,tile.width,tile.height);
      gl.bindTexture(gl.TEXTURE_2D,oceanTexture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,tile);
      gl.generateMipmap(gl.TEXTURE_2D);
    }).catch(error=>console.warn("Could not load ocean texture",error));
    const attributes = ["point","tint","kind"].map(key => gl.getAttribLocation(scene.result,key));
    const corner = gl.getAttribLocation(sky.result,"corner");
    const skyBuffer=gl.createBuffer(), terrain=gl.createBuffer(), ocean=gl.createBuffer(), moving=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    function upload(buffer,mesh,usage) {
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh.data),usage);
    }
    function draw(buffer,count) {
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      attributes.forEach((location,i) => {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location,i===2?1:3,gl.FLOAT,false,28,i*12);
      });
      gl.drawArrays(gl.TRIANGLES,0,count);
      attributes.forEach(location => gl.disableVertexAttribArray(location));
    }
    const modelBuffers=new Map();
    function drawModel(uniforms,name,x,y,z,yaw,size,sway=0,rate=0,phase=0,basis) {
      const model=DiveModels.models[name];
      if (!model) return false;
      if (!modelBuffers.has(name)) {
        const buffer=gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        gl.bufferData(gl.ARRAY_BUFFER,model.data,gl.STATIC_DRAW);
        modelBuffers.set(name,buffer);
      }
      const sin=Math.sin(yaw), cos=Math.cos(yaw);
      gl.uniform3f(uniforms.modelOrigin,x,y,z);
      gl.uniformMatrix3fv(uniforms.modelBasis,false,basis || [cos,0,sin,0,1,0,-sin,0,cos]);
      gl.uniform4f(uniforms.modelParams,size,sway,rate,phase);
      draw(modelBuffers.get(name),model.data.length/7);
      return true;
    }
    let loaded;
    function render(world, camera, time, lamp, particles = [], gear={}) {
      const ratio = Math.min(devicePixelRatio || 1, 1.6);
      const w = Math.max(1,Math.round(canvas.clientWidth*ratio)), h = Math.max(1,Math.round(canvas.clientHeight*ratio));
      if (canvas.width !== w || canvas.height !== h) { canvas.width=w; canvas.height=h; }
      gl.viewport(0,0,w,h);
      if (loaded !== world) {
        loaded=world;
        upload(terrain,world.mesh,gl.STATIC_DRAW);
        upload(ocean,world.water,gl.STATIC_DRAW);
      }
      const f=direction(camera.yaw,camera.pitch), r=[Math.cos(camera.yaw),0,Math.sin(camera.yaw)];
      const up=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]];
      const eye=[camera.x,camera.y,camera.z], wet=camera.y<0, depth=cap(-camera.y/46,0,1);
      const fog=wet?[.035-depth*.024,.281-depth*.19,.32-depth*.197]:[.33,.60,.64];
      const scale=[1.38*h/w,1.38];
      function setup(pass) {
        gl.useProgram(pass.result);
        const u=pass.uniforms;
        gl.uniform3fv(u.forward,f); gl.uniform3fv(u.right,r); gl.uniform3fv(u.up,up);
        gl.uniform3fv(u.fog,fog); gl.uniform2fv(u.scale,scale); gl.uniform1f(u.time,time);
        return u;
      }
      gl.disable(gl.DEPTH_TEST);
      const skyUniforms=setup(sky);
      gl.uniform1f(skyUniforms.wet,Number(wet));
      gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner,2,gl.FLOAT,false,0,0);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.disableVertexAttribArray(corner);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const u=setup(scene);
      gl.uniform3fv(u.eye,eye); gl.uniform1f(u.lamp,lamp);
      gl.uniform4f(u.modelParams,0,0,0,0);
      gl.uniform1f(u.held,0);
      draw(terrain,world.mesh.data.length/7);
      drawModel(u,"shopkeeper",-2.6,1.54,5.42,Math.PI,1.78);
      const live=new Mesh();
      const plane=gear.crashPlane ?? world.planeWreck;
      if (plane) {
        const {x,y,z,pitch}=plane, sin=Math.sin(pitch), cos=Math.cos(pitch);
        const size=6.4;
        drawModel(u,"plane",x,y,z,0,size,0,0,0,[1,0,0,0,cos,sin,0,-sin,cos]);
        const propeller=DiveModels.models.planePropeller;
        if (propeller) {
          const {pivot,times,angles}=propeller;
          const elapsed=plane.flightTime===undefined ? 0 : plane.flightTime % times.at(-1);
          const end=times.findIndex(key=>key>elapsed), start=end-1;
          const delta=angles[end]-angles[start];
          const fraction=(elapsed-times[start])/(times[end]-times[start]);
          const angle=angles[start]+Math.atan2(Math.sin(delta),Math.cos(delta))*fraction;
          const spinSin=Math.sin(angle), spinCos=Math.cos(angle);
          const [px,py,pz]=pivot;
          drawModel(u,"planePropeller",x+size*px,y+size*(cos*py-sin*pz),z+size*(sin*py+cos*pz),0,size,0,0,0,
            [spinCos,cos*spinSin,sin*spinSin,-spinSin,cos*spinCos,sin*spinCos,0,-sin,cos]);
        }
      }
      if (gear.departureBoat) {
        const {x,z,progress}=gear.departureBoat;
        const y=.48+Math.sin(time*3)*.055;
        const hasBoatModel=drawModel(u,"boat",x,y+.36,z,0,4.6);
        if (!hasBoatModel) {
          live.box(x,y,z,2,.65,3.6,"#b05c38");
          live.gem(x,y,z-1.8,1,.32,1.3,"#b05c38",0,0,4);
          live.box(x,y+.36,z-.1,1.75,.13,3.65,"#dac398");
          live.box(x,y+.65,z-.65,.65,.55,.45,"#dae3d2");
          live.box(x,y+.9,z-.84,.63,.27,.06,"#678c8d");
          live.box(x,y+.12,z+1.96,.44,.63,.39,"#303f3e");
        }
        const deckY=y+(hasBoatModel ? .41 : .425);
        if (!drawModel(u,"character",x,deckY+.81,z+.35,0,1.62)) {
          live.box(x,deckY+.28,z+.35,.42,.56,.31,"#34685d");
          live.gem(x,deckY+.68,z+.35,.15,.18,.14,"#c99b76",0,0,8);
        }
        for (let i=1;i<=10;i++) {
          const trail=i*.62;
          for (const side of [-1,1]) live.gem(x+side*(.4+trail*.18),.035,z+2+trail,
            .12+progress*.26,.025,.29,"#b3ded6",time+i,1,4);
        }
      }
      for (const item of world.loot) {
        if (item.taken) continue;
        const {x,y,z,type}=item, turn=item.id*.83;
        const highlighted=gear.scanHighlight?.item===item && time<gear.scanHighlight.until;
        const glow=highlighted?.55+Math.sin(time*9)*.22:0;
        const color=highlighted?"#64ffd0":Goods[type][4], material=highlighted?7:1;
        if (highlighted) gl.uniform1f(u.scanGlow,glow);
        if (type===BARREL) {
          if (!drawModel(u,"barrel",x,y,z,turn,1.3)) live.gem(x,y,z,.46,.64,.46,color,turn,material,10);
        } else if (type===FLASHLIGHT) {
          if (!drawModel(u,"flashlight",x,y,z,turn,.68)) live.box(x,y,z,.18,.18,.62,color,turn,material);
        } else if (type===COMPASS || !drawModel(u,item.id%2===0?"scrap":"scrap2",x,y,z,turn,.72)) {
          if ([0,2,6,9,COMPASS].includes(type)) live.gem(x,y,z,type===2?.46:.29,type>=9?.4:.22,.27,color,turn,material);
          else live.box(x,y,z,.45+type*.025,.28,.46,color,turn,material);
          live.box(x,y+.11,z,.23,.12,.22,"#d3ede0",turn,0);
        }
        if (highlighted) gl.uniform1f(u.scanGlow,0);
        const gleam=highlighted?.09+glow*.12:.043+Math.sin(time*3+item.id)*.019;
        live.gem(x,y+(type===BARREL?.74:.48),z,gleam,gleam*1.7,gleam,"#b8f4dd",time,material,4);
      }
      for (const fish of world.fish) {
        const a=time*.65+fish.phase, x=fish.x+Math.cos(a)*2.5, z=fish.z+Math.sin(a)*2.5;
        const y=fish.y+Math.sin(a*1.6)*.35, s=fish.size;
        if (Math.hypot(x-camera.x,y-camera.y,z-camera.z)>31) continue;
        const yaw=Math.atan2(-Math.sin(a),-Math.cos(a));
        if (!drawModel(u,fish.model,x,y,z,yaw,s,.13,6,fish.phase)) {
          live.gem(x,y,z,s*.2,s*.18,s*.56,"#83c6b7",yaw,0,4);
        }
      }
      const shark=world.shark;
      const alive=shark.health>0, sinkTime=time-shark.diedAt;
      const sinking=!alive && sinkTime>=0 && sinkTime<3.2;
      const sinkY=sinking ? Math.max(world.floor(shark.x,shark.z)+.38,shark.y-sinkTime*(.55+sinkTime*.42)) : shark.y;
      const sharkRange=Math.hypot(shark.x-camera.x,sinkY-camera.y,shark.z-camera.z);
      if ((alive || sinking) && sharkRange<53) {
        let basis;
        if (sinking) {
          const roll=Math.min(sinkTime*1.8,Math.PI*.6);
          const c=Math.cos(shark.yaw), s=Math.sin(shark.yaw), cr=Math.cos(roll), sr=Math.sin(roll);
          basis=[c*cr,sr,s*cr,-c*sr,cr,-s*sr,-s,0,c];
        }
        if (!drawModel(u,"shark",shark.x,sinkY,shark.z,shark.yaw,3.5,alive?.14:0,shark.alert?6:3.5,0,basis)) {
          live.gem(shark.x,sinkY,shark.z,.46,.48,1.66,"#6b94a0",shark.yaw,0,6);
          if (alive) live.gem(shark.x,sinkY+.4,shark.z,.13,.44,.34,"#527a86",shark.yaw,0,4);
        }
        if (alive && wet && sharkRange<18) {
          const point=(x,y,depth)=>[
            shark.x+r[0]*x+up[0]*y+f[0]*depth,
            shark.y+1.15+up[1]*y+f[1]*depth,
            shark.z+r[2]*x+up[2]*y+f[2]*depth
          ];
          live.quad(point(-.8,0,0),point(.8,0,0),point(.8,.18,0),point(-.8,.18,0),rgb("#261d24"),1,7);
          const end=-.76+1.52*shark.health/shark.maxHealth;
          live.quad(point(-.76,.035,-.03),point(end,.035,-.03),point(end,.145,-.03),point(-.76,.145,-.03),rgb("#ff9d80"),1,7);
        }
      }
      for (const burst of shark.bloodBursts) {
        const age=(time-burst.time)/.85;
        if (age<0 || age>=1) continue;
        for (let i=0;i<16;i++) {
          const angle=i*2.4, radius=age*(.5+i%5*.27), size=(.09+i%4*.038)*(1-age);
          live.gem(burst.x+Math.cos(angle)*radius,burst.y+Math.sin(i*1.7)*radius*.65+age*.3,
            burst.z+Math.sin(angle)*radius,size,size*.8,size,i%3 ? "#bd233c" : "#78152e",angle,4,5);
        }
      }
      for (const bubble of particles) live.gem(bubble.x,bubble.y,bubble.z,bubble.size,bubble.size,bubble.size,"#a8d9d7",0,0,4);
      for (const [i,{x,y,z,size}] of (gear.smoke ?? []).entries()) {
        live.gem(x,y,z,size,size*.82,size*.94,i%2 ? "#546067" : "#3c464d",i*2.4,0,7);
      }
      if (gear.shot) {
        const {origin,aim,range,time: firedAt}=gear.shot;
        const travel=1.2+(time-firedAt)*82;
        if (travel>=1.2 && travel<range) {
          const point=origin.map((n,i)=>n+aim[i]*travel);
          live.gem(...point,.035,.035,.36,"#e4dcc6",Math.atan2(aim[0],-aim[2]),0,4);
        }
      }
      gl.uniform4f(u.modelParams,0,0,0,0);
      upload(moving,live,gl.DYNAMIC_DRAW);
      draw(moving,live.data.length/7);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      draw(ocean,world.water.data.length/7);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      if (gear.weapon && wet) {
        const thrustAge=time-gear.spearThrustAt;
        const thrust=gear.weapon==="spear" && thrustAge>=0
          ? Math.max(0,Math.min(thrustAge/.075,(.28-thrustAge)/.205)) : 0;
        const reach=1.03+.48*thrust;
        const hand=eye.map((n,i)=>n+f[i]*reach+r[i]*.29-up[i]*.24);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniform1f(u.held,1);
        const basis=[...r,...up,...f.map(n=>-n)];
        if (!drawModel(u,gear.weapon,...hand,0,.94,0,0,0,basis)) {
          const heldMesh=new Mesh();
          const grip=eye.map((n,i)=>n+f[i]*reach+r[i]*.29-up[i]*.24);
          heldMesh.gem(...grip,.023,.035,.49,"#bdac8c",camera.yaw,0,4);
          upload(moving,heldMesh,gl.DYNAMIC_DRAW);
          draw(moving,heldMesh.data.length/7);
        }
      }
    }
    return {render,textureReady};
  }

  return {make,floorAt,renderer,direction,cap};
})();
