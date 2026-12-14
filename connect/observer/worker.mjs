import {measure,identify,readDetails,reader} from "./read.mjs";

/* START: Private, one-shot inherited handles. EOF also cancels the interval. */
if(process.stdin.isTTY||process.stdout.isTTY||process.argv.length!==2)process.exit(1);
const stop=()=>process.exit(2);
const watchdog=setTimeout(stop,82000);
process.stdin.once("end",stop);process.stdin.on("error",stop);process.stdout.on("error",stop);
// One bounded private pipe frame at a time. The website worker has neither
// this protocol nor access to these inherited handles.
const input=Buffer.alloc(160);
let used=0,started=false,pending;
process.stdin.on("data",async chunk=>{
  if((started&&!pending)||chunk.length+used>input.length||chunk.some(n=>n>127))return stop();
  chunk.copy(input,used);used+=chunk.length;chunk.fill(0);
  if(!input.subarray(0,used).includes(10))return;
  if(started){
    const proof=pending;
    pending=null;
    const offset=proof.prefix.length;
    if(used!==offset+(proof.scoped?64:0)+2||input[used-2]!==13||input[used-1]!==10||
      input.toString("ascii",0,offset)!==proof.prefix||proof.signal.aborted)return stop();
    const secret=input.subarray(offset,used-2);
    if(secret.some(n=>!(n>=48&&n<=57||n>=97&&n<=102)))return stop();
    const value=proof.scoped?Buffer.from(secret):null;
    input.fill(0);used=0;
    proof.resolve(value);
    return;
  }
  const control=input.toString("ascii",0,used);
  const frame=/^([a-f0-9]{64})\|([a-f0-9]{64})\|([01ISD])(\|R)?\r?\n$/.exec(control);
  if(!frame||frame[0]!==control)return stop();
  started=true;input.fill(0);used=0;
  const emit=(...fields)=>process.stdout.write([frame[1],...fields].join("|")+"\n");
  const expected=Buffer.from(frame[2],"hex");
  const client=reader((key,sequence,port,signal)=>new Promise(resolve=>{
    if(pending||signal.aborted)return stop();
    const scoped=Boolean(frame[4]);
    pending={prefix:[frame[1],"verified",sequence,port].join("|")+(scoped?"|":""),scoped,signal,resolve};
    emit("socket",sequence,port,key);
  }));
  if(frame[3]==="I")await identify(expected,emit,client);
  else if(frame[3]==="S"||frame[3]==="D")await readDetails(expected,frame[3]==="D",emit,client);
  else await measure(expected,frame[3]==="1",emit,client);
  clearTimeout(watchdog);
  process.stdin.pause();process.stdin.destroy();
  process.stdout.end(()=>process.exit(0));
});
/* END: Private handles */
