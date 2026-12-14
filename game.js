"use strict";

const get = id => document.getElementById(id);
const canvas = get("view"), panel = get("panel"), overlay = get("overlay"), hud = get("hud");
const saveKey = "below-the-break-v1";
const dollars = n => "$" + n.toLocaleString("en-US");
const upgradeKeys = Object.keys(Upgrades);
const sharkSpeed = { patrol:2.9, chase:9.2, attack:15 };
const boatKeyPrice=5000, departureDuration=8;
const crashBlackoutDuration=1, levelFlightDuration=2, diveDuration=2.8;
const crashImpactTime=levelFlightDuration+diveDuration, crashDuration=crashImpactTime+3.2;
const salvageRespawnSeconds=15;
const weapons = {
  spear: {name:"Diving spear",price:200,range:4.1},
  speargun: {name:"Speargun",price:2000,range:16}
};

function newGameState() {
  return {
    money:0, earnings:0, site:0, complete:false, muted:false, boatKey:false,
    ownedWeapons:[], equippedWeapon:null,
    levels:Object.fromEntries(upgradeKeys.map(key => [key,0])),
    cargo:Goods.map(() => 0), taken:Sites.map(() => [])
  };
}

function load() {
  const defaults = newGameState();
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey));
    if (saved) {
      const {spear:legacySpeargun,...progress}=saved;
      const ownedWeapons=progress.ownedWeapons ?? (legacySpeargun? ["speargun"] : []);
      return {
        ...defaults,...progress,ownedWeapons,equippedWeapon:progress.equippedWeapon ?? ownedWeapons[0] ?? null,
        levels:{...defaults.levels,...saved.levels},
        cargo:defaults.cargo.map((_,i)=>saved.cargo?.[i]??0)
      };
    }
  } catch {}
  return null;
}

let state = load();
let hasExpedition=Boolean(state);
state ??= newGameState();
const value = key => Upgrades[key].values[state.levels[key]];
const cargoTotal = column => state.cargo.reduce((total,n,i) => total+n*Goods[i][column],0);
function save() {
  hasExpedition=true;
  try { localStorage.setItem(saveKey,JSON.stringify(state)); } catch {}
}

function clearSave() {
  hasExpedition=false;
  try { localStorage.removeItem(saveKey); } catch {}
}

const keys = new Set(), velocity = {x:0,y:0,z:0};
const camera = {x:0,y:2.22,z:2.8,yaw:0,pitch:-.16};
const preview = {x:2.4,y:-3.6,z:-9,yaw:-.42,pitch:-.18};
let world = World.make(state.site), introWorld = World.make(0), bubbles = [];
let render, textureReady;
try {
  ({render,textureReady} = World.renderer(canvas));
} catch (error) {
  get("start").disabled = true;
  get("resumeGame").disabled = true;
  get("intro").querySelector("p").textContent = error.message;
}
updateMainMenu();
let oxygen = value("tank"), target, mode = "intro", menuTab = "dealer", notice = "";
let deathMessage="";
let departureAt=0;
let crashAt=0, crashSplashPlayed=false;
let toastTime = 0, spawnBubble = 0, lastScan = 0, pressureTime = 0, lockTime = 0;
let scanHighlight;
let health=100, nextThrust=0;
let dodgeAt=-Infinity;
let spearShot;
let spearThrustAt=-Infinity;
let biteShakeAt=-Infinity, biteTurnDirection=1;
let dragging = false, previousTime = 0;
let audio, audioOutput;
const audioClips={
  surface:{file:"sea-waves-with-birds-loop-1185.wav",loop:true,volume:.45},
  deep:{file:"diving-in-deep-water-1312.wav",loop:true,volume:.40},
  plane:{file:"seaplane.wav",loop:true,volume:.55},
  splash:{file:"jump-into-the-water-1180.wav",volume:.65},
  buying:{file:"buying.wav",volume:.55},
  attacked:{file:"attacked.wav",volume:.65},
  speargun:{file:"speargunshot.wav",volume:.65}
};

function applyTaken() {
  const compass=world.loot.find(item=>item.type===COMPASS);
  if (compass) compass.taken=state.complete || state.cargo[COMPASS]>0 || state.taken[state.site].includes(compass.id);
}
applyTaken();

async function preloadAudio(onLoaded) {
  if (!window.AudioContext || !window.OfflineAudioContext) return;
  const decoder=new OfflineAudioContext(1,1,44100);
  await Promise.all(Object.values(audioClips).map(async clip=>{
    try {
      const response=await fetch("audio/"+clip.file);
      if (!response.ok) throw Error("HTTP "+response.status);
      clip.buffer=await decoder.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn("Could not load "+clip.file,error);
    } finally {
      onLoaded();
    }
  }));
}

function startAudio() {
  if (audio) { audio.resume().catch(() => {}); return; }
  if (!window.AudioContext) return;
  audio = new AudioContext();
  audioOutput=audio.createGain();
  audioOutput.gain.value=state.muted ? 0 : 1;
  audioOutput.connect(audio.destination);
  for (const clip of Object.values(audioClips)) {
    if (!clip.loop || !clip.buffer) continue;
    clip.gain=audio.createGain();
    clip.gain.gain.value=0;
    clip.gain.connect(audioOutput);
    const source=audio.createBufferSource();
    source.buffer=clip.buffer;
    source.loop=true;
    source.connect(clip.gain);
    source.start();
  }
}

function playClip(name) {
  const clip=audioClips[name];
  if (!clip.buffer || state.muted) return false;
  const source=audio.createBufferSource(), gain=audio.createGain();
  source.buffer=clip.buffer;
  gain.gain.value=clip.volume;
  source.connect(gain).connect(audioOutput);
  source.start();
  return true;
}

function sound(notes, volume=.095) {
  if (!audio || state.muted) return;
  notes.forEach((frequency,index) => {
    const at=audio.currentTime+index*.075, oscillator=audio.createOscillator(), gain=audio.createGain();
    oscillator.type="sine"; oscillator.frequency.setValueAtTime(frequency,at);
    oscillator.frequency.exponentialRampToValueAtTime(frequency*1.13,at+.14);
    gain.gain.setValueAtTime(.001,at); gain.gain.exponentialRampToValueAtTime(volume,at+.022);
    gain.gain.exponentialRampToValueAtTime(.001,at+.21);
    oscillator.connect(gain).connect(audioOutput);
    oscillator.start(at); oscillator.stop(at+.22);
  });
}

function updateAudio(time) {
  if (!audio) return;
  const now=audio.currentTime;
  const deep=mode==="play" && camera.y<-.12;
  const surface=mode==="station" || mode==="briefing" || (mode==="play" && !deep);
  const flightTime=time-crashAt-crashBlackoutDuration;
  const flying=mode==="crash" && flightTime>=0 && flightTime<crashImpactTime;
  audioOutput.gain.setTargetAtTime(state.muted ? 0 : 1,now,.03);
  audioClips.surface.gain?.gain.setTargetAtTime(surface ? audioClips.surface.volume : 0,now,.16);
  audioClips.deep.gain?.gain.setTargetAtTime(deep ? audioClips.deep.volume : 0,now,.16);
  audioClips.plane.gain?.gain.setTargetAtTime(flying ? audioClips.plane.volume : 0,now,.08);
}

function notify(message, payout=false) {
  const toast=get("toast");
  toast.textContent=message;
  toast.classList.remove("payout");
  if (payout) { void toast.offsetWidth; toast.classList.add("payout"); }
  toastTime=performance.now()+3600;
}

function resetAtStation(faceDealer=false) {
  Object.assign(camera,{x:0,y:2.22,z:2.8,yaw:faceDealer ? -2.15 : 0,pitch:-.16});
  Object.assign(velocity,{x:0,y:0,z:0});
  oxygen=value("tank");
  health=100;
  dodgeAt=-Infinity;
  scanHighlight=undefined;
  bubbles=[];
}

const touchLayout=matchMedia("(pointer:coarse), (any-pointer:coarse) and (max-width:1024px)");
const stick=get("stick");
const analog={x:0,y:0};
let stickId, lookId, lastLook;
const heldButtons=new Map();
const interactButton=get("interactButton");
if (touchLayout.matches) {
  document.querySelector(".intro-controls").textContent="Joystick to move ? Swipe to look ? Tap Use to interact";
}

function localDelta(x,y) {
  return getComputedStyle(document.body).transform==="none" ? [x,y] : [y,-x];
}

function moveStick(event) {
  const rect=stick.getBoundingClientRect();
  const [x,y]=localDelta(event.clientX-rect.left-rect.width/2,event.clientY-rect.top-rect.height/2);
  const distance=Math.hypot(x,y), radius=rect.width*.38;
  const amount=World.cap((distance/radius-.08)/.92,0,1);
  analog.x=x*amount/(distance||1);
  analog.y=y*amount/(distance||1);
  stick.firstElementChild.style.transform="translate("+analog.x*radius+"px,"+analog.y*radius+"px)";
}

function resetTouch() {
  stickId=lookId=undefined;
  for (const button of heldButtons.values()) button.classList.remove("held");
  heldButtons.clear();
  analog.x=analog.y=0;
  stick.firstElementChild.style.transform="";
}
window.addEventListener("resize",resetTouch);
stick.addEventListener("pointerdown",event=>{
  if (mode!=="play" || stickId!==undefined) return;
  stickId=event.pointerId;
  stick.setPointerCapture(stickId);
  moveStick(event);
});
stick.addEventListener("pointermove",event=>{
  if (event.pointerId===stickId) moveStick(event);
});
canvas.addEventListener("pointerdown",event=>{
  if (mode!=="play" || event.pointerType!=="touch") return;
  event.preventDefault();
  if (lookId!==undefined) return;
  lookId=event.pointerId;
  canvas.setPointerCapture(lookId);
  lastLook=event;
});
canvas.addEventListener("pointermove",event=>{
  if (event.pointerId!==lookId || mode!=="play") return;
  const [x,y]=localDelta(event.clientX-lastLook.clientX,event.clientY-lastLook.clientY);
  lastLook=event;
  camera.yaw+=x*.005;
  camera.pitch=World.cap(camera.pitch-y*.005,-1.48,1.48);
});
for (const button of document.querySelectorAll('[data-code="Space"],[data-code="dive"],[data-code="attack"]')) {
  button.addEventListener("pointerdown",event=>{
    if (mode!=="play") return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    heldButtons.set(event.pointerId,button);
    button.classList.add("held");
    if (button.dataset.code==="attack") useWeapon();
  });
}
function isHeld(code) {
  for (const button of heldButtons.values()) if (button.dataset.code===code) return true;
  return false;
}
get("touchControls").addEventListener("click",event=>{
  const code=event.target.dataset.code;
  if (mode!=="play" || !code) return;
  if (code==="attack") {
    // Pointer presses already fired. Keep keyboard and assistive clicks working.
    if (event.detail===0) useWeapon();
    return;
  }
  handleAction(code);
});
window.addEventListener("lostpointercapture",event=>{
  if (event.pointerId===lookId) lookId=undefined;
  const button=heldButtons.get(event.pointerId);
  if (button) {
    heldButtons.delete(event.pointerId);
    if (!isHeld(button.dataset.code)) button.classList.remove("held");
  }
  if (event.pointerId===stickId) {
    stickId=undefined;
    analog.x=analog.y=0;
    stick.firstElementChild.style.transform="";
  }
});

function capture() {
  if (touchLayout.matches) return;
  lockTime=performance.now()+280;
  if (!canvas.requestPointerLock) return;
  try { canvas.requestPointerLock()?.catch(() => {}); } catch {}
}

function resume() {
  mode="play";
  overlay.hidden=true;
  hud.hidden=false;
  target=undefined;
  notice="";
  startAudio();
  capture();
}

function updateMainMenu() {
  get("resumeGame").hidden=!hasExpedition;
  get("start").classList.toggle("primary",!hasExpedition);
  get("start").classList.toggle("secondary",hasExpedition);
}

function open(kind, tab="dealer") {
  mode=kind;
  menuTab=tab;
  notice="";
  keys.clear();
  resetTouch();
  dragging=false;
  if (document.pointerLockElement === canvas) document.exitPointerLock();
  overlay.hidden=false;
  overlay.classList.add("menu");
  get("intro").hidden=true;
  get("introSite").hidden=true;
  panel.hidden=false;
  showPanel();
}

function lines(items, selling=false) {
  if (!items.length) return "<p>Your salvage harness is empty.</p>";
  return items.map(([type,count]) => {
    const [name,price,weight,rarity]=Goods[type];
    return `<div class="row"><div><strong>${name} × ${count}</strong><small>${rarity} · ${weight} kg each · ${dollars(price)} each</small></div>
      <div>${selling ? `<button class="secondary" data-action="sell" data-id="${type}">Sell one</button>` : `<strong>${dollars(price*count)}</strong>`}</div></div>`;
  }).join("");
}

function showPanel() {
  const cargo=state.cargo.map((count,type) => [type,count]).filter(([,count]) => count);
  let title="", content="", kicker="DIVE STATION";
  if (mode==="briefing") {
    title="Scrap dealer";
    content=`<p>Glad you made it. There’s a shark out there, so be careful when you dive. If it lunges, press ${touchLayout.matches?"Dodge":"<kbd>Z</kbd>"} just before it bites to dodge.</p>
      <p>Bring me what you salvage. Once you’ve earned ${dollars(boatKeyPrice)}, you can buy the Boat Key and head home.</p>
      <div class="panel-footer"><button class="primary" data-action="close">Start diving</button></div>`;
  } else if (mode==="death") {
    title="You died";
    content=`<p>${deathMessage}</p><div class="panel-footer">
      <button class="secondary" data-action="main-menu">Main Menu</button>
      <button class="secondary" data-action="settings">Settings</button>
      <button class="primary" data-action="restart">Restart</button>
    </div>`;
  } else if (mode==="departed") {
    kicker="CREDITS";
    title="Below the Break";
    content=`<p>Game by Daniel</p>
      <h3>3D models from Sketchfab</h3>
      <ul class="model-credits">
        <li><a href="https://sketchfab.com/3d-models/cartoon-plane-f312ec9f87794bdd83630a3bc694d8ea" target="_blank" rel="noopener">Cartoon Plane</a> by antonmoek · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/free-duckos-bloxycola-f10f22ea0f744dc5addf7f29f1693b96" target="_blank" rel="noopener">(FREE) Ducko's Bloxycola</a> by Ducko · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/3d-flashlight-model-simple-and-functional-14476903af1d4dfd9d4b1845ac16b2af" target="_blank" rel="noopener">3D Flashlight Model – Simple and Functional</a> by 1_floki_1 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/clown-fish-low-poly-animated-af7ba2aa41d2413098a59b21cfda79c2" target="_blank" rel="noopener">Clown Fish Low Poly Animated</a> by Denys Almaral · <a href="https://sketchfab.com/licenses" target="_blank" rel="noopener">SKETCHFAB Standard</a></li>
        <li><a href="https://sketchfab.com/3d-models/fish-low-poly-rigged-animated-77b7c7c352c94ab08081ba221858c9c2" target="_blank" rel="noopener">Fish - Low Poly - Rigged - Animated</a> by kharalos · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/low-poly-boat-21df7f234e2e4a139e0b06632083c937" target="_blank" rel="noopener">Low Poly Boat</a> by eucalyp555 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/low-poly-spear-105ad58220994d93a9ab738c70b5d92f" target="_blank" rel="noopener">Low Poly Spear</a> by davidskalin · <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC-BY-NC-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/lowpoly-punk-gear-504cf0afb2f44d2bb33002e9e4967406" target="_blank" rel="noopener">Lowpoly Punk Gear</a> by Khyoocumber · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/lowpoly-shark-11ebf5e43adc40adbf424b4957c48a9c" target="_blank" rel="noopener">Lowpoly Shark</a> by Nimmerschnell · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/lp-barrel-low-poly-cartoon-pack-097758a22c2c404cbbaaf121e71690e2" target="_blank" rel="noopener">LP barrel low poly cartoon pack</a> by anuB_Bios Corp · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/ps2-psx-lowpoly-character-d737592243fc433e842d745f8e7f296f" target="_blank" rel="noopener">PS2 / PSX Lowpoly Character</a> by Loco · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/speargun-51a11ded278642e2a021cdd8ef98f866" target="_blank" rel="noopener">Speargun</a> by whitegaruda · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
        <li><a href="https://sketchfab.com/3d-models/the-tavern-old-man-f9932a88070940edb0d1bac736e48aaa" target="_blank" rel="noopener">The Tavern - Old man</a> by François Espagnet · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC-BY-4.0</a></li>
      </ul>
      <p>Models were adapted for the game’s renderer.</p>
      <p><strong>Thank you for playing!</strong></p>
      <div class="panel-footer"><button class="primary" data-action="main-menu">Main Menu</button></div>`;
  } else if (mode==="death-settings") {
    title="Settings";
    content=`<div class="panel-footer"><button class="secondary" data-action="death-back">Back</button>
      <button class="secondary" data-action="mute">${state.muted?"Enable":"Mute"} audio</button></div>`;
  } else if (mode==="pause") {
    title="Dive paused"; kicker=Sites[state.site].name.toUpperCase();
    content=`<div class="controls">
      ${touchLayout.matches ? "<span>Move with the stick. Push fully for speed.</span><span>Swipe to look.</span><span>Hold Dive to descend or Up to surface.</span><span>Tap Collect, Climb or Use when in range.</span>" : `<span><kbd>WASD</kbd> Move</span><span><kbd>MOUSE</kbd> Look</span>
      <span><kbd>SPACE</kbd> Swim up</span><span>Look down and move to dive</span>
      <span><kbd>SHIFT</kbd> Swim faster</span><span><kbd>E</kbd> Interact</span>
      <span><kbd>TAB</kbd> Cargo</span><span><kbd>Q</kbd> Scan with upgrade</span>
      <span><kbd>F</kbd> Toggle dive light</span><span><kbd>ESC</kbd> Pause</span>
      <span><kbd>LMB</kbd> Use equipped weapon</span><span><kbd>Z</kbd> Dodge a shark bite</span>`}
      </div><div class="panel-footer"><button class="secondary" data-action="main-menu">Main Menu</button><button class="secondary" data-action="mute">${state.muted?"Enable":"Mute"} audio</button><button class="secondary" data-action="restart">Restart dive</button></div>`;
  } else if (mode==="inventory") {
    title="Salvage harness"; kicker="CARGO";
    content=lines(cargo)+`<div class="panel-footer"><span>${cargoTotal(2)} / ${value("bag")} kg</span><strong class="positive">${dollars(cargoTotal(1))} total value</strong></div>`;
  } else if (mode==="complete") {
    title="The vault is logged"; kicker="EXPEDITION COMPLETE";
    content=`<p>The Vault Compass has been logged and sold. You reached all four dive sites and earned ${dollars(state.earnings)} in salvage payouts.</p><p>The station stays open for further dives.</p>`;
  } else {
    const tabs=[["dealer","Scrap dealer"],["gear","Equipment"],["chart","Dive chart"]];
    title=tabs.find(([id]) => id===menuTab)[1];
    content=`<div class="tabs">${tabs.map(([id,label]) => `<button class="secondary ${id===menuTab?"active":""}" data-action="tab" data-id="${id}">${label}</button>`).join("")}</div>`;
    if (menuTab==="dealer") {
      content+=lines(cargo,true)+`<div class="panel-footer"><span>Career earnings ${dollars(state.earnings)}</span><button class="primary" data-action="sell-all" ${cargo.length?"":"disabled"}>Sell all · ${dollars(cargoTotal(1))}</button></div>`;
      content+=`<div class="row"><div><strong>Boat Key</strong><small>Buy passage home and leave the dive station</small></div>
        <button class="secondary" data-action="depart" ${!state.boatKey && state.money<boatKeyPrice?"disabled":""}>${state.boatKey?"Depart":dollars(boatKeyPrice)}</button></div>`;
    } else if (menuTab==="gear") {
      content+=upgradeKeys.map(key => {
        const upgrade=Upgrades[key], level=state.levels[key], cost=upgrade.costs[level];
        const next=cost ? ` · Next ${upgrade.values[level+1]}${upgrade.unit}` : "";
        return `<div class="row"><div><strong>${upgrade.name}</strong><small>${value(key)}${upgrade.unit}${next}</small></div><button class="secondary" data-action="buy" data-id="${key}" ${!cost||state.money<cost?"disabled":""}>${cost ? dollars(cost) : "Max level"}</button></div>`;
      }).join("");
      content+=Object.entries(weapons).map(([id,weapon]) => {
        const owned=state.ownedWeapons.includes(id), equipped=state.equippedWeapon===id;
        return `<div class="row"><div><strong>${weapon.name}</strong><small>${weapon.range} m range · Left click underwater</small></div>
          <button class="secondary" data-action="equip-weapon" data-id="${id}" ${equipped || (!owned && state.money<weapon.price)?"disabled":""}>${equipped?"Equipped":owned?"Equip":dollars(weapon.price)}</button></div>`;
      }).join("");
    } else {
      content+=Sites.map((site,i) => {
        const locked=site.suit>state.levels.suit;
        const detail=locked ? ` · Requires ${Upgrades.suit.values[site.suit]} m suit` : "";
        return `<div class="row"><div><strong>${site.name}${i===state.site?" · Current":""}</strong><small>${site.type} · ${site.floor} m${detail}</small></div><button class="secondary" data-action="travel" data-id="${i}" ${locked?"disabled":""}>${locked?"Locked":i===state.site?"Redeploy":"Deploy"}</button></div>`;
      }).join("");
      content+="<p>Deploying refreshes ordinary salvage at the selected site.</p>";
    }
  }
  const canResume=!["briefing","death","death-settings","departed"].includes(mode);
  panel.classList.toggle("shop-panel",mode==="station");
  panel.innerHTML=`<div class="panel-head"><div class="kicker">${kicker}</div>${canResume?`<button class="secondary" data-action="close">${mode==="complete"?"Keep diving":"Resume"} <span aria-hidden="true">↗</span></button>`:""}</div>
    <div class="panel-body"><h2>${title}</h2>${mode==="station"?`<p>Available credits <strong class="positive">${dollars(state.money)}</strong></p>`:""}${content}<p id="menuNotice" role="status">${notice}</p></div>`;
}

function sell(type) {
  if (type !== undefined && !state.cargo[type]) return;
  const payout=type===undefined?cargoTotal(1):Goods[type][1];
  if (!payout) return;
  const compass=state.cargo[COMPASS]>0 && (type===undefined || type===COMPASS);
  if (type===undefined) state.cargo.fill(0);
  else state.cargo[type]--;
  state.money+=payout;
  state.earnings+=payout;
  if (compass) state.complete=true;
  save();
  sound([520,660,825,1040]);
  if (compass) open("complete");
  notice=`+${dollars(payout)} credited`;
  notify(notice,true);
  showPanel();
  get("menuNotice").animate?.([{opacity:0,transform:"translateY(7px)"},{opacity:1,transform:"translateY(0)"}],{duration:420});
}

function deploy(site) {
  state.site=site;
  state.taken[site]=[];
  resetDiveWorld();
  save();
  resume();
}

function resetDiveWorld() {
  world=World.make(state.site);
  applyTaken();
  resetAtStation();
  pressureTime=0;
  lastScan=0;
  nextThrust=0;
  spearShot=undefined;
  spearThrustAt=-Infinity;
  biteShakeAt=-Infinity;
}

let lampOn=true;
panel.addEventListener("click",event => {
  const button=event.target.closest("button[data-action]");
  if (!button || button.disabled) return;
  const {action,id}=button.dataset;
  if ((mode==="pause" || mode==="death" || mode==="departed") && action==="main-menu") {
    if (mode==="departed") resetDiveWorld();
    else if (mode==="death") resetAtStation();
    biteShakeAt=-Infinity;
    mode="intro";
    hud.hidden=true;
    panel.hidden=true;
    overlay.classList.remove("menu");
    get("intro").hidden=false;
    get("introSite").hidden=false;
    updateMainMenu();
    get(hasExpedition ? "resumeGame" : "start").focus();
    return;
  }
  if (mode==="death" && action==="settings") open("death-settings");
  if (mode==="death-settings" && action==="death-back") open("death");
  if (action==="close") resume();
  if (action==="mute") { state.muted=!state.muted; save(); showPanel(); }
  if ((mode==="pause" || mode==="death") && action==="restart") {
    const freshState={...newGameState(),muted:state.muted};
    if (mode==="death") {
      Object.assign(freshState,{
        money:state.money,
        earnings:state.earnings,
        levels:state.levels,
        ownedWeapons:state.ownedWeapons,
        equippedWeapon:state.equippedWeapon,
        boatKey:state.boatKey
      });
    }
    Object.assign(state,freshState);
    lampOn=true;
    deploy(state.site);
    notify("New expedition started");
    return;
  }
  if (mode!=="station") return;
  if (action==="depart") {
    if (!state.boatKey) {
      if (state.money<boatKeyPrice) return;
      state.money-=boatKeyPrice;
      state.boatKey=true;
      save();
      playClip("buying");
    }
    mode="departure";
    departureAt=performance.now()/1000;
    keys.clear();
    overlay.hidden=true;
    hud.hidden=true;
    return;
  }
  if (action==="tab") { menuTab=id; showPanel(); }
  if (action==="sell") sell(Number(id));
  if (action==="sell-all") sell();
  if (action==="equip-weapon" && Object.hasOwn(weapons,id)) {
    const weapon=weapons[id];
    if (!state.ownedWeapons.includes(id)) {
      if (state.money<weapon.price) return;
      state.money-=weapon.price;
      state.ownedWeapons.push(id);
      if (!playClip("buying")) sound([420,590,765]);
    }
    state.equippedWeapon=id;
    save();
    notice=`${weapon.name} equipped`;
    showPanel();
  }
  if (action==="buy") {
    const cost=Upgrades[id]?.costs[state.levels[id]];
    if (!cost || state.money<cost) return;
    state.money-=cost; state.levels[id]++;
    if (id==="tank") oxygen=value("tank");
    if (id==="light") lampOn=true;
    save();
    notice=`${Upgrades[id].name} fitted`;
    if (!playClip("buying")) sound([420,590,765]);
    showPanel();
  }
  if (action==="travel") {
    const site=Number(id);
    if (!Sites[site] || Sites[site].suit>state.levels.suit) return;
    deploy(site);
    notify(`Arrived at ${Sites[site].name}`);
  }
});

function distance(object) {
  return Math.hypot(object.x-camera.x,object.y-camera.y,object.z-camera.z);
}

function clearView(object) {
  const steps=Math.ceil(distance(object)/.18);
  for (let i=1;i<steps-1;i++) {
    const t=i/steps;
    const x=camera.x+(object.x-camera.x)*t;
    const y=camera.y+(object.y-camera.y)*t;
    const z=camera.z+(object.z-camera.z)*t;
    if (y<World.floorAt(state.site,x,z)-.03) return false;
    if (world.solids.some(s => Math.abs(x-s.x)<s.w/2 && Math.abs(y-s.y)<s.h/2 && Math.abs(z-s.z)<s.d/2)) return false;
  }
  return true;
}

function findTarget() {
  const facing=World.direction(camera.yaw,camera.pitch);
  let best, score=Infinity;
  const candidates=camera.y<-.15 ? world.loot : camera.y>.65 && onDeck() ? world.terminals : [];
  for (const object of candidates) {
    if (object.taken) continue;
    const d=distance(object);
    if (object.type===BARREL) {
      if (d<=2.2 && clearView(object) && (score>=0 || d<distance(best))) {
        best=object; score=-1;
      }
      continue;
    }
    if (d>.01 && d<3.25) {
      const dot=((object.x-camera.x)*facing[0]+(object.y-camera.y)*facing[1]+(object.z-camera.z)*facing[2])/d;
      const rank=(1-dot)*11+d*.1;
      if (dot>.94 && rank<score && clearView(object)) { best=object; score=rank; }
    }
  }
  if (!best && canClimb()) return {action:"climb",label:"Climb to the station"};
  return best;
}

function interact() {
  target=findTarget();
  if (!target) return;
  if (target.action==="climb") {
    camera.x=World.cap(camera.x,-3.65,3.65);
    camera.z=World.cap(camera.z,.85,5.15);
    camera.y=2.22;
    Object.assign(velocity,{x:0,y:0,z:0});
    return;
  }
  if (target.action) { open("station",target.action); return; }
  const [name,,weight]=Goods[target.type];
  if (cargoTotal(2)+weight>value("bag")) {
    notify(`Harness full · ${weight} kg needed`);
    return;
  }
  state.cargo[target.type]++;
  if (target.type===COMPASS) state.taken[state.site].push(target.id);
  else target.respawnAt=performance.now()/1000+salvageRespawnSeconds;
  target.taken=true;
  save();
  sound([475,705]);
  notify(target.type===BARREL ? "Barrel scrapped · $200 of salvage added" : `Recovered ${name} · +${weight} kg`);
  target=undefined;
}

function scan() {
  const range=value("scanner");
  if (!range) { notify("Fit a salvage scanner at the station"); return; }
  const now=performance.now();
  if (now<lastScan) return;
  lastScan=now+1200;
  const closest=world.loot.filter(item => !item.taken && distance(item)<=range)
    .sort((a,b) => distance(a)-distance(b))[0];
  scanHighlight=closest ? {item:closest,until:now/1000+6} : undefined;
  if (!closest) { notify("No salvage in scanner range"); return; }
  const angle=Math.atan2(closest.x-camera.x,-(closest.z-camera.z))-camera.yaw;
  const bearing=Math.atan2(Math.sin(angle),Math.cos(angle))*180/Math.PI;
  const turn=Math.abs(bearing)<12?"ahead":`${Math.round(Math.abs(bearing))}° ${bearing<0?"left":"right"}`;
  notify(`${Goods[closest.type][0]} · ${Math.round(distance(closest))} m · ${turn} · ${Math.round(-closest.y)} m depth`);
  sound([430,625],.05);
}

const controlled=new Set(["KeyW","KeyA","KeyS","KeyD","Space","ShiftLeft","ShiftRight","KeyE","Tab","Escape","KeyQ","KeyF","KeyZ"]);
const cashCheat="g191";
let cheatInput="";
window.addEventListener("keydown",event => {
  if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length===1) {
    cheatInput=(cheatInput+event.key.toLowerCase()).slice(-cashCheat.length);
    if (cheatInput===cashCheat && (mode==="play" || mode==="station")) {
      cheatInput="";
      state.money+=5000;
      save();
      const message=`+${dollars(5000)} credited`;
      if (mode==="station") {
        notice=message;
        showPanel();
      } else {
        notify(message,true);
      }
    }
  }
  if (["intro","crash","briefing","departure","departed"].includes(mode) || !controlled.has(event.code)) return;
  if (mode==="death" || mode==="death-settings") {
    if (event.code==="Escape" && mode==="death-settings") open("death");
    return;
  }
  if (mode!=="play" && (event.code==="Space" || (event.code==="Tab" && document.activeElement?.closest("#panel")))) return;
  event.preventDefault();
  keys.add(event.code);
  if (event.repeat) return;
  handleAction(event.code);
});
function handleAction(code) {
  if (code==="Escape") { if (mode==="play") open("pause"); else resume(); return; }
  if (code==="Tab") {
    if (mode==="play") open("inventory");
    else if (mode==="inventory") resume();
    return;
  }
  if (mode!=="play") return;
  if (code==="KeyE") interact();
  if (code==="KeyQ") scan();
  if (code==="KeyZ" && camera.y<-.15) {
    const time=performance.now()/1000;
    if (time-dodgeAt>=1) dodgeAt=time;
  }
  if (code==="KeyF") {
    if (!value("light")) { notify("Fit a dive light at the station"); return; }
    lampOn=!lampOn;
    notify(lampOn?"Dive light on":"Dive light off");
  }
}
window.addEventListener("keyup",event => keys.delete(event.code));
window.addEventListener("blur",() => { keys.clear(); if (mode==="play") open("pause"); });
document.addEventListener("pointerlockchange",() => {
  if (mode==="play" && document.pointerLockElement!==canvas && performance.now()>lockTime) open("pause");
});
canvas.addEventListener("mousedown",event => {
  if (mode!=="play" || event.button!==0) return;
  if (document.pointerLockElement===canvas) useWeapon();
  else { dragging=true; capture(); }
});
window.addEventListener("mouseup",() => { dragging=false; });
window.addEventListener("mousemove",event => {
  if (mode!=="play" || (document.pointerLockElement!==canvas && !dragging)) return;
  camera.yaw+=event.movementX*.0027;
  camera.pitch=World.cap(camera.pitch-event.movementY*.0027,-1.48,1.48);
});
get("resumeGame").addEventListener("click",() => {
  if (!hasExpedition) return;
  get("intro").hidden=true;
  get("introSite").hidden=true;
  resume();
});

get("start").addEventListener("click",() => {
  state={...newGameState(),muted:state.muted};
  clearSave();
  lampOn=true;
  cheatInput="";
  resetDiveWorld();
  get("intro").hidden=true;
  get("introSite").hidden=true;
  mode="crash";
  crashAt=performance.now()/1000;
  crashSplashPlayed=false;
  get("crashBlackout").hidden=false;
  overlay.hidden=true;
  startAudio();
});

function onDeck(x=camera.x,z=camera.z) { return Math.abs(x)<4.5 && z>0 && z<6; }

function canClimb() {
  if (camera.y<-.15 || camera.y>.65 || onDeck()) return false;
  const edgeX=World.cap(camera.x,-4.5,4.5);
  const edgeZ=World.cap(camera.z,0,6);
  return Math.hypot(camera.x-edgeX,camera.z-edgeZ)<=1;
}

function collide(x,y,z) {
  return world.solids.some(s => Math.abs(x-s.x)<s.w/2+.24 && Math.abs(y-s.y)<s.h/2+.25 && Math.abs(z-s.z)<s.d/2+.24);
}

function recover(reason) {
  const lost=cargoTotal(1);
  const compass=world.loot.find(item=>item.type===COMPASS);
  if (compass) state.taken[state.site]=state.taken[state.site].filter(id=>id!==compass.id);
  state.cargo.fill(0);
  applyTaken();
  save();
  sound([220,150]);
  deathMessage=lost ? `${reason} · ${dollars(lost)} in cargo lost` : reason;
  hud.hidden=true;
  open("death");
}

function useWeapon() {
  if (camera.y>=-.15) return;
  const weapon=weapons[state.equippedWeapon];
  if (!weapon) { notify("Buy a weapon at the station shop"); return; }
  const time=performance.now()/1000;
  if (time<nextThrust) return;
  nextThrust=time+.65;
  const shark=world.shark, range=distance(shark);
  const aim=World.direction(camera.yaw,camera.pitch);
  const along=(shark.x-camera.x)*aim[0]+(shark.y-camera.y)*aim[1]+(shark.z-camera.z)*aim[2];
  const ranged=state.equippedWeapon==="speargun";
  const hit=shark.health>0 && range<=weapon.range && along>0 && range*range-along*along<1.1**2 && clearView(shark);
  if (ranged) spearShot={origin:[camera.x,camera.y,camera.z],aim,range:hit?along:weapon.range,time};
  else spearThrustAt=time;
  if (!ranged || !playClip("speargun")) sound(ranged?[170,105]:[135,190],.07);
  if (!hit) return;
  shark.bloodBursts=shark.bloodBursts.filter(burst=>time-burst.time<.85);
  shark.bloodBursts.push({x:shark.x-aim[0]*.42,y:shark.y-aim[1]*.42,z:shark.z-aim[2]*.42,time});
  shark.health--;
  if (!shark.health) {
    shark.diedAt=time;
    shark.alert=false;
  } else {
    shark.spottedPlayer=true;
    shark.alert=true;
    shark.retreatUntil=time;
  }
  sound(shark.health ? [220,160] : [220,290,385]);
  notify(shark.health ? "Spear hit" : "Shark killed");
}

function updateShark(dt,time) {
  const shark=world.shark;
  if (!shark.health) return;
  const wet=camera.y<-.15, range=distance(shark), retreating=time<shark.retreatUntil;
  let attacking=time<shark.attackUntil;
  if (camera.y>.65 && onDeck()) shark.spottedPlayer=false;
  else if (wet && range<10) shark.spottedPlayer=true;
  shark.alert=attacking || (shark.spottedPlayer && !retreating);
  if (!attacking && shark.alert && wet && range<2.45 && time>=shark.biteAt && clearView(shark)) {
    const dx=camera.x-shark.x, dz=camera.z-shark.z;
    const bearing=Math.hypot(dx,dz)>.1 ? Math.atan2(dx,-dz) : shark.yaw;
    const attackX=Math.sin(bearing), attackZ=-Math.cos(bearing);
    shark.attackGoal={x:shark.x+16*attackX,y:camera.y,z:shark.z+16*attackZ};
    shark.exitBearing=bearing+Math.PI/2;
    shark.exitSpeed=sharkSpeed.attack;
    shark.attackUntil=time+1.01;
    shark.retreatUntil=shark.attackUntil+1.8;
    shark.biteAt=time+2.2;
    attacking=true;
    if (time-dodgeAt<=.3) {
      velocity.x+=4*Math.cos(bearing);
      velocity.z+=4*Math.sin(bearing);
      notify("Shark bite dodged");
    } else {
      health=Math.max(0,health-34);
      get("damageFlash").animate([{opacity:1},{opacity:0}], {duration:320,easing:"ease-out"});
      if (!playClip("attacked")) sound([100,78],.14);
      if (!health) { recover("Shark attack"); return; }
      velocity.x+=2.5*attackX;
      velocity.z+=2.5*attackZ;
      biteShakeAt=time;
      const sharkSide=Math.sin(bearing+Math.PI-camera.yaw);
      biteTurnDirection=sharkSide>.05 ? -1 : 1;
      notify(`Shark bite · ${health}% health`);
    }
  }
  const phase=time*.18;
  const goal=attacking ? shark.attackGoal : retreating
    ? {x:shark.x+Math.sin(shark.exitBearing)*5,y:shark.y,z:shark.z-Math.cos(shark.exitBearing)*5}
    : shark.alert ? camera
    : {x:7+Math.sin(phase)*14,y:shark.homeY+Math.sin(phase*2)*.65,z:shark.homeZ+Math.cos(phase)*9};
  const dx=goal.x-shark.x, dy=goal.y-shark.y, dz=goal.z-shark.z;
  const swimSpeed=attacking ? sharkSpeed.attack : retreating ? shark.exitSpeed : shark.alert ? sharkSpeed.chase : sharkSpeed.patrol;
  const step=Math.min(1,dt*swimSpeed/Math.max(.01,Math.hypot(dx,dy,dz)));
  const horizontalDistance=Math.hypot(dx,dz);
  let travel=horizontalDistance*step;
  if (horizontalDistance>.001) {
    const heading=Math.atan2(dx,-dz);
    const turn=heading-shark.yaw;
    shark.yaw+=Math.atan2(Math.sin(turn),Math.cos(turn))*(attacking?1:Math.min(1,dt*5));
    if (!retreating) travel*=Math.max(0,Math.cos(heading-shark.yaw));
  }
  const x=shark.x+Math.sin(shark.yaw)*travel, z=shark.z-Math.cos(shark.yaw)*travel;
  const y=World.cap(shark.y+dy*step,World.floorAt(state.site,x,z)+.75,-.65);
  if (!collide(x,shark.y,shark.z)) shark.x=x;
  if (!collide(shark.x,shark.y,z)) shark.z=z;
  if (!collide(shark.x,y,shark.z)) shark.y=y;
}

function update(dt,time) {
  if (isHeld("attack") && state.equippedWeapon && time>=nextThrust) useWeapon();
  for (const item of world.loot) {
    if (time>=item.respawnAt && !world.respawnLoot(item,value("suit"))) item.respawnAt=time+1;
  }
  const wet=camera.y<-.12, deck=onDeck() && camera.y>.55;
  const side=analog.x+Number(keys.has("KeyD"))-Number(keys.has("KeyA"));
  const forward=-analog.y+Number(keys.has("KeyW"))-Number(keys.has("KeyS"));
  const ascend=isHeld("Space") || keys.has("Space");
  const diveHeld=!deck && !ascend && isHeld("dive");
  const diving=!deck && !ascend && (forward!==0 || side!==0) && camera.pitch<(wet?0:-.3);
  const f=World.direction(camera.yaw,wet || diving ? camera.pitch : 0);
  const fast=Math.hypot(analog.x,analog.y)>.95 || keys.has("ShiftLeft")||keys.has("ShiftRight");
  const speed=(wet?value("fins"):deck?3.3:3.0)*(fast?1.47:1);
  const moveX=f[0]*forward+Math.cos(camera.yaw)*side;
  const moveZ=f[2]*forward+Math.sin(camera.yaw)*side;
  const swimY=f[1]*forward;
  const moveY=deck ? 0 : diveHeld ? -.95 : ascend ? Math.max(0,swimY)+.95 : diving ? f[1]*Math.min(1,Math.hypot(side,forward)) : swimY;
  const scale=speed/Math.max(1,Math.hypot(moveX,moveY,moveZ)), accel=1-Math.exp(-dt*(wet?3.25:7.5));
  velocity.x+=(moveX*scale-velocity.x)*accel;
  velocity.z+=(moveZ*scale-velocity.z)*accel;
  const vertical=deck ? (2.22-camera.y)*8 : moveY*scale+(!wet && !ascend && !diving && !diveHeld?(.24-camera.y)*4:0);
  velocity.y+=(vertical-velocity.y)*accel;
  const x=World.cap(camera.x+velocity.x*dt,-69,69);
  if (!collide(x,camera.y,camera.z)) camera.x=x;
  else velocity.x=0;
  const z=World.cap(camera.z+velocity.z*dt,-78,54);
  if (!collide(camera.x,camera.y,z)) camera.z=z;
  else velocity.z=0;
  const floor=World.floorAt(state.site,camera.x,camera.z)+.38;
  const limit=-value("suit");
  const y=World.cap(camera.y+velocity.y*dt,Math.max(floor,limit),onDeck() && deck?2.22:.48);
  if (deck && !onDeck()) {
    camera.y=Math.max(.48,camera.y-4.1*dt);
    playClip("splash");
  }
  else if (!collide(camera.x,y,camera.z)) camera.y=y;
  else velocity.y=0;
  if (y===limit && velocity.y<0 && time>pressureTime) {
    pressureTime=time+3;
    notify("Pressure limit · Upgrade your suit to dive deeper");
  }
  if (camera.y<-.12) {
    oxygen-=dt*(fast&&Math.hypot(moveX,moveY,moveZ)>.1?1.28:1);
    if (time>spawnBubble) {
      spawnBubble=time+(fast?.12:.38);
      bubbles.push({x:camera.x+f[0]*.27+(Math.random()-.5)*.22,y:camera.y-.1,z:camera.z+f[2]*.32,size:.035,age:0});
      if (fast) sound([115,165],.018);
    }
    if (oxygen<=0) { recover("Out of oxygen"); return; }
  } else {
    oxygen=Math.min(value("tank"),oxygen+dt*34);
    if (deck) health=Math.min(100,health+dt*30);
  }
  updateShark(dt,time);
  if (mode!=="play") return;
  bubbles=bubbles.filter(bubble => bubble.age<3 && bubble.y<0);
  for (const bubble of bubbles) { bubble.age+=dt; bubble.y+=dt*.68; bubble.x+=Math.sin(bubble.age*7)*dt*.18; }
  target=findTarget();
}

function display() {
  const percent=Math.ceil(Math.max(0,oxygen)/value("tank")*100);
  get("oxygenText").textContent=percent+"%";
  get("oxygenFill").style.width=percent+"%";
  get("healthBar").value=health;
  get("healthText").textContent=Math.ceil(health)+"%";
  hud.classList.toggle("low",percent<=20);
  hud.classList.toggle("target",Boolean(target));
  get("money").textContent=dollars(state.money);
  get("capacity").textContent=`${cargoTotal(2)}/${value("bag")} kg`;
  get("depth").textContent=Math.max(0,-camera.y).toFixed(1)+" m";
  get("siteLabel").textContent=Sites[state.site].name.toUpperCase();
  const prompt=get("prompt");
  const label=target?.label || (target?.type===BARREL ? "Scrap barrel" : target ? Goods[target.type][0] : "");
  const hint=target?.action ? "Interact" : (target ? `Collect · ${dollars(Goods[target.type][1])} · ${Goods[target.type][2]} kg` : "");
  if (prompt.dataset.label!==label) {
    prompt.dataset.label=label;
    const action=!target ? "Use" : target.action==="climb" ? "Climb" : target.action ? "Use" : "Collect";
    interactButton.textContent=action;
    interactButton.disabled=!target;
    const key=touchLayout.matches?action:"E";
    if (target?.type===BARREL) prompt.innerHTML=`<kbd>${key}</kbd> Scrap barrel<small>$200 salvage · 5 kg</small>`;
    else prompt.innerHTML=target?.action==="climb" ? `<kbd>${key}</kbd> ${label}` : (label?`${label}<small><kbd>${key}</kbd> ${hint}</small>`:"");
  }
  const shark=world.shark, danger=get("danger"), time=performance.now()/1000;
  danger.hidden=!(shark.alert && camera.y<-.15);
  if (!danger.hidden) {
    danger.textContent=time>=shark.biteAt && distance(shark)<4.7 ? "Z · DODGE" : "SHARK PURSUIT";
  }
  let goal=state.boatKey || state.money>=boatKeyPrice
    ? "Visit the scrap dealer to take the boat home"
    : `Salvage and sell scrap for the boat home · ${dollars(state.money)} / ${dollars(boatKeyPrice)}`;
  if (camera.y<-.12 && percent<=25) goal="Oxygen low · Hold Space to surface";
  else if (camera.y>=-.12 && !onDeck() && !canClimb()) goal="Swim back to the station and approach the edge of the dock";
  else if (camera.y>=-.12 && onDeck() && cargoTotal(2)) goal="Find the dealer at the rear of the deck";
  else if (state.complete) goal="Vault expedition complete";
  else if (state.site===3) goal="Search the far end of the ruins for the Vault Compass";
  get("objective").textContent=goal;
  if (performance.now()>toastTime) get("toast").textContent="";
}

function renderCrash(time) {
  const flightTime=time-crashAt-crashBlackoutDuration;
  if (flightTime<0) return;
  const elapsed=Math.min(flightTime,crashDuration);
  const sink=World.cap((elapsed-crashImpactTime)/2.5,0,1);
  const settled=sink*sink*(3-2*sink);
  const wreck=introWorld.planeWreck;
  const speed=31/diveDuration;
  const descent=World.cap((elapsed-levelFlightDuration)/diveDuration,0,1);
  const plane={
    x:wreck.x,
    y:17.1-16*descent**2+(wreck.y-1.1)*settled,
    z:wreck.z+7+speed*Math.max(0,crashImpactTime-elapsed)-7*settled,
    pitch:-.39*descent+(wreck.pitch+.39)*settled,
    flightTime:Math.min(elapsed,crashImpactTime)
  };
  const view={x:plane.x+8,y:plane.y*.55+2.4-2*settled,z:plane.z-4,yaw:0,pitch:0};
  const dx=plane.x-view.x, dy=plane.y-view.y, dz=plane.z-view.z;
  view.yaw=Math.atan2(dx,-dz);
  view.pitch=Math.atan2(dy,Math.hypot(dx,dz));
  const splashAge=elapsed-crashImpactTime;
  const spray=[], smoke=[];
  for (let i=0;i<20;i++) {
    const emission=Math.floor(elapsed/.07)-i;
    const emittedAt=emission*.07;
    if (emittedAt<levelFlightDuration || emittedAt>=crashImpactTime) continue;
    const age=elapsed-emittedAt;
    const emittedDescent=(emittedAt-levelFlightDuration)/diveDuration;
    smoke.push({x:plane.x+Math.sin(emission*1.8)*age*.38,
      y:17.5-16*emittedDescent**2+age*.55,z:wreck.z+8+speed*(crashImpactTime-emittedAt),
      size:(.20+age*.69)*(1-age/1.45)});
  }
  if (splashAge>=0 && !crashSplashPlayed) {
    crashSplashPlayed=true;
    if (!playClip("splash")) sound([95,57,41],.52);
  }
  if (splashAge>=0 && splashAge<1.1) {
    for (let i=0;i<28;i++) {
      const angle=i*2.4, radius=splashAge*(1.2+i%6*.62);
      spray.push({x:plane.x+Math.cos(angle)*radius,z:wreck.z+6+Math.sin(angle)*radius,
        y:.12+(4+i%5)*splashAge-7*splashAge**2,size:.10+i%3*.045});
    }
  }
  for (let i=0;i<12;i++) {
    const age=splashAge-i*.15;
    if (age<0 || age>1.9) continue;
    smoke.push({x:wreck.x+age*.6+Math.sin(i*2.4)*age*.40,
      y:.35+age*2.1,z:wreck.z+7+Math.cos(i*2.4)*age*.55,
      size:(.48+age*.78)*(1-age/1.9)});
  }
  render(introWorld,view,time,8,spray,{crashPlane:plane,smoke});
  get("crashBlackout").hidden=true;
  if (elapsed>=crashDuration) {
    save();
    resetAtStation(true);
    open("briefing");
    panel.querySelector('[data-action="close"]').focus();
  }
}

function frame(now) {
  const time=now/1000, dt=Math.min(.05,time-(previousTime||time));
  previousTime=time;
  if (mode==="play") { update(dt,time); display(); }
  updateAudio(time);
  if (mode==="intro") {
    preview.y=-3.6+Math.sin(time*.54)*.15;
    preview.yaw=-.42+Math.sin(time*.24)*.045;
    render(introWorld,preview,time,12);
  } else if (mode==="crash") {
    renderCrash(time);
  } else if (mode==="departure" || mode==="departed") {
    const elapsed=World.cap(time-departureAt,0,departureDuration);
    const progress=elapsed/departureDuration;
    const boatX=6.4, boatZ=4.5-35*progress**1.5;
    const viewX=boatX-8+3*progress, viewY=3.1+3*progress;
    const viewZ=boatZ+5+7*progress;
    const dx=boatX-viewX, dz=boatZ-viewZ;
    const view={x:viewX,y:viewY,z:viewZ,yaw:Math.atan2(dx,-dz),pitch:Math.atan2(.7-viewY,Math.hypot(dx,dz))};
    render(world,view,departureAt+elapsed,0,[],{departureBoat:{x:boatX,z:boatZ,progress}});
    if (mode==="departure" && elapsed>=departureDuration) {
      state=newGameState();
      lampOn=true;
      cheatInput="";
      clearSave();
      open("departed");
      const creditsTitle=panel.querySelector("h2");
      creditsTitle.tabIndex=-1;
      panel.scrollTop=0;
      creditsTitle.focus({preventScroll:true});
    }
  } else {
    const shakeAge=time-biteShakeAt;
    const shakeStrength=Math.max(0,1-shakeAge/.28)**2;
    const turnStrength=Math.min(1,shakeAge/.06)*Math.max(0,1-Math.max(0,shakeAge-.17)/.33)**2;
    const view=mode==="play" && turnStrength>0 ? {
      ...camera,
      yaw:camera.yaw+biteTurnDirection*.38*turnStrength+Math.sin(shakeAge*65)*.045*shakeStrength,
      pitch:camera.pitch+Math.sin(shakeAge*83)*.03*shakeStrength
    } : camera;
    render(world,view,time,lampOn?value("light"):0,bubbles,{
      weapon:state.equippedWeapon,shot:spearShot,spearThrustAt,scanHighlight
    });
  }
  requestAnimationFrame(frame);
}

async function initialize() {
  if (render) {
    const total=DiveModels.count+Object.keys(audioClips).length+1;
    let loaded=0;
    function advance() {
      const percent=Math.floor(++loaded*100/total);
      get("loadProgress").value=percent;
      get("loadPercent").textContent=percent+"%";
    }
    await Promise.all([
      DiveModels.load(advance),
      textureReady.then(advance),
      preloadAudio(advance).catch(error=>console.warn("Audio unavailable",error))
    ]);
    const now=await new Promise(requestAnimationFrame);
    frame(now);
  }
  get("loading").hidden=true;
  overlay.hidden=false;
}
initialize();
