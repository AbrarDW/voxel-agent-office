// All sound is made here on the fly: short alerts, and quiet music that never repeats exactly.
let ctx=null, music=null, bar=0, next=0, timer=0; const vol={alerts:0,music:0};
const hz = n => 440*2**((n-69)/12);
/** Browsers allow sound only after a click or key press, so call this from one. */
export function wake() { if (!vol.alerts && !vol.music) return; try { ctx ||= new AudioContext(); ctx.resume().then(play); } catch { /* no sound here */ } }
function note(out, f, at, len, type, level) {
  const o=ctx.createOscillator(), g=ctx.createGain(); o.type=type; o.frequency.value=f; g.gain.setValueAtTime(.0001,at); g.gain.exponentialRampToValueAtTime(level,at+.015); g.gain.exponentialRampToValueAtTime(.0001,at+len); o.connect(g).connect(out); o.start(at); o.stop(at+len+.02);
}
export function chime(notes) { if (vol.alerts && ctx?.state==='running') notes.forEach((f,i) => note(ctx.destination,f,ctx.currentTime+i*.13,.2,'square',.12*vol.alerts)); }
const CHORDS=[[60,64,67,71],[57,60,64,67],[53,57,60,64],[55,59,62,65],[60,64,67,71],[52,55,59,62],[53,57,60,64],[55,60,62,67]], SCALE=[72,74,76,79,81,84];
function schedule() {
  if (ctx?.state!=='running' || !vol.music) return; if (next<ctx.currentTime) next=ctx.currentTime+.05;
  while (next<ctx.currentTime+3.5) {                             // well ahead, because hidden tabs run timers slowly
    const c=CHORDS[bar%CHORDS.length], beat=.42; note(music,hz(c[0]-12),next,beat*3.6,'triangle',.3); c.forEach((n,i) => note(music,hz(n),next+i*.03,beat*3.8,'sine',.09));
    let last=Math.random()*SCALE.length|0; for (let i=0;i<8;i++) if (Math.random()<(bar%4===3?.3:.5)) { last=Math.max(0,Math.min(SCALE.length-1,last+(Math.random()*3|0)-1)); note(music,hz(SCALE[last]),next+i*beat/2,.35,'triangle',.1); }
    next+=beat*4; bar++;
  }
}
function play() {
  if (!ctx) return; if (!music) { const soft=ctx.createBiquadFilter(); soft.type='lowpass'; soft.frequency.value=1800; music=ctx.createGain(); music.connect(soft).connect(ctx.destination); }
  music.gain.setTargetAtTime(vol.music*.35,ctx.currentTime,.2); clearInterval(timer); if (vol.music) { schedule(); timer=setInterval(schedule,900); }
}
export function setVolume(kind, v) { vol[kind]=v; if (ctx) play(); }
