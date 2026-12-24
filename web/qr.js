// A small QR code maker (text up to 230 bytes, error level L), so the private link never leaves this computer to be drawn.
const EC=[0,7,10,15,20,26,18,20,24,30], BLOCKS=[0,1,1,1,1,1,2,2,2,2], TOTAL=[0,26,44,70,100,134,172,196,242,292], ALIGN=[[],[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46]];
const EXP=[], LOG=[]; for (let i=0,x=1;i<255;i++) { EXP[i]=x; LOG[x]=i; x<<=1; if (x&256) x^=0x11d; } const mul=(a,b) => a&&b ? EXP[(LOG[a]+LOG[b])%255] : 0;
export function errorCodes(data, n) {
  let gen=[1]; for (let i=0;i<n;i++) { const next=Array(gen.length+1).fill(0); gen.forEach((g,j) => { next[j]^=g; next[j+1]^=mul(g,EXP[i]); }); gen=next; }
  const r=[...data,...Array(n).fill(0)]; for (let i=0;i<data.length;i++) { const f=r[i]; if (f) gen.forEach((g,j) => { r[i+j]^=mul(g,f); }); } return r.slice(data.length);
}
const bch=(v,poly,n) => { let r=v<<n; const top=32-Math.clz32(poly); while (32-Math.clz32(r)>=top) r^=poly<<(32-Math.clz32(r)-top); return v<<n|r; };
export const formatBits=(mask,level=1) => bch(level<<3|mask,0x537,10)^0x5412, versionBits=v => bch(v,0x1f25,12);
export const MASKS=[(r,c) => (r+c)%2,r => r%2,(r,c) => c%3,(r,c) => (r+c)%3,(r,c) => ((r>>1)+(c/3|0))%2,(r,c) => r*c%2+r*c%3,(r,c) => (r*c%2+r*c%3)%2,(r,c) => ((r+c)%2+r*c%3)%2];

/** Rows of true (dark) and false. */
export function qr(text) {
  const bytes=[...new TextEncoder().encode(text)], v=TOTAL.findIndex((t,i) => i && t-EC[i]*BLOCKS[i]>=bytes.length+2); if (v<0) throw new Error('Too long for a QR code'); const room=TOTAL[v]-EC[v]*BLOCKS[v];
  let bits='0100'+bytes.length.toString(2).padStart(8,'0')+bytes.map(b => b.toString(2).padStart(8,'0')).join('')+'0000'; const data=bits.match(/.{8}/g).map(b => parseInt(b,2)); for (let i=0;data.length<room;i++) data.push(i%2?17:236);
  const size=room/BLOCKS[v], blocks=Array.from({length:BLOCKS[v]},(_,i) => data.slice(i*size,(i+1)*size)), ecs=blocks.map(b => errorCodes(b,EC[v])), all=[]; for (let i=0;i<size;i++) for (const b of blocks) all.push(b[i]); for (let i=0;i<EC[v];i++) for (const e of ecs) all.push(e[i]);
  const N=17+4*v, m=Array.from({length:N},() => Array(N).fill(null)), set=(r,c,d) => { if (r>=0&&c>=0&&r<N&&c<N) m[r][c]=!!d; };
  for (const [R,C] of [[0,0],[0,N-7],[N-7,0]]) for (let r=-1;r<8;r++) for (let c=-1;c<8;c++) { const e=Math.max(Math.abs(r-3),Math.abs(c-3)); set(R+r,C+c,e!==2&&e!==4); }
  for (let i=8;i<N-8;i++) { set(6,i,i%2===0); set(i,6,i%2===0); }
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (!((r<9&&c<9)||(r<9&&c>N-9)||(r>N-9&&c<9))) for (let i=-2;i<3;i++) for (let j=-2;j<3;j++) set(r+i,c+j,Math.max(Math.abs(i),Math.abs(j))!==1);
  const stamp=(g,mask) => { const f=formatBits(mask), bit=i => !!(f>>i&1); for (let i=0;i<15;i++) { const r=i<6?i:i<8?i+1:N-15+i, c=i<8?N-1-i:i<9?7:14-i; g[r][8]=bit(i); g[8][c]=bit(i); } g[N-8][8]=true; return g; };
  stamp(m,0); if (v>6) { const f=versionBits(v); for (let i=0;i<18;i++) { const a=i/3|0, b=N-11+i%3; m[a][b]=m[b][a]=!!(f>>i&1); } }
  const free=m.map(r => r.map(x => x===null)), stream=all.flatMap(b => [...b.toString(2).padStart(8,'0')].map(Number)); let k=0, up=true;
  for (let c=N-1;c>0;c-=2) { if (c===6) c--; for (let i=0;i<N;i++) { const r=up?N-1-i:i; for (const x of [c,c-1]) if (free[r][x]) m[r][x]=!!stream[k++]; } up=!up; }
  const tries=MASKS.map((f,i) => stamp(m.map((row,r) => row.map((d,c) => free[r][c] ? d!==(f(r,c)===0) : d)),i)); return tries.map(g => [penalty(g),g]).sort((a,b) => a[0]-b[0])[0][1];
}
function penalty(g) {
  const N=g.length; let p=0, dark=0; for (const lines of [g,g[0].map((_,c) => g.map(r => r[c]))]) for (const l of lines) { let run=1; for (let i=1;i<=N;i++) if (l[i]===l[i-1]) run++; else { if (run>=5) p+=run-2; run=1; } const s=l.map(Number).join(''); for (let i=0;i<N-10;i++) if (['10111010000','00001011101'].includes(s.slice(i,i+11))) p+=40; }
  for (let r=0;r<N;r++) for (let c=0;c<N;c++) { dark+=g[r][c]; if (r&&c&&g[r][c]===g[r-1][c]&&g[r][c]===g[r][c-1]&&g[r][c]===g[r-1][c-1]) p+=3; } return p+Math.floor(Math.abs(dark/N/N-.5)*20)*10;
}
export function drawQr(canvas, text) { const g=qr(text), n=g.length+8, s=Math.max(4,Math.floor(264/n)), x=canvas.getContext('2d'); canvas.width=canvas.height=n*s; x.fillStyle='#fff'; x.fillRect(0,0,n*s,n*s); x.fillStyle='#000'; g.forEach((r,i) => r.forEach((d,j) => { if (d) x.fillRect((j+4)*s,(i+4)*s,s,s); })); }
