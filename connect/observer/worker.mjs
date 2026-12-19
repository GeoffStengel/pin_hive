import {measure,identify,readDetails,reader,ownerReader} from "./read.mjs";

/* START: Private, one-shot inherited handles. EOF also cancels the interval. */
if(process.stdin.isTTY||process.stdout.isTTY||process.argv.length!==2)process.exit(1);
const stop=()=>process.exit(2);
const watchdog=setTimeout(stop,82000);
process.stdin.once("end",stop);process.stdin.on("error",stop);process.stdout.on("error",stop);
// One bounded private pipe frame at a time. The website worker has neither
// this protocol nor access to these inherited handles.
let input=Buffer.alloc(160);
let used=0,started=false,pending;
process.stdin.on("data",async chunk=>{
  if((started&&!pending)||chunk.length+used>input.length||chunk.some(n=>n>127))return stop();
  chunk.copy(input,used);used+=chunk.length;chunk.fill(0);
  if(!input.subarray(0,used).includes(10))return;
  if(started){
    const proof=pending;
    pending=null;
    const offset=proof.prefix.length;
    if(used<offset+2||input[used-2]!==13||input[used-1]!==10||
      input.toString("ascii",0,offset)!==proof.prefix||proof.signal.aborted)return stop();
    const data=input.toString("ascii",offset,used-2);
    let value=null;
    if(proof.scoped){
      if(data==="denied")proof.reject(Object.assign(Error("Denied"),{code:"KUBO_DENIED"}));
      else{
        const bytes=Buffer.from(data,"base64");
        if(!bytes.length||bytes.length>262160||bytes.toString("base64")!==data)return stop();
        try{value=new TextDecoder("utf8",{fatal:true,ignoreBOM:true}).decode(bytes);}
        catch{return stop();}
      }
    }else if(data)return stop();
    input.fill(0,0,used);used=0;
    if(data!=="denied")proof.resolve(value);
    return;
  }
  const control=input.toString("ascii",0,used);
  const frame=/^([a-f0-9]{64})\|([a-f0-9]{64})\|([01ISD])(\|R)?\r?\n$/.exec(control);
  if(!frame||frame[0]!==control)return stop();
  started=true;input.fill(0);used=0;
  const emit=(...fields)=>process.stdout.write([frame[1],...fields].join("|")+"\n");
  const expected=Buffer.from(frame[2],"hex");
  if(frame[4])input=Buffer.alloc(349700);
  const exchange=(key,sequence,port,signal)=>new Promise((resolve,reject)=>{
    if(pending||signal.aborted)return stop();
    const scoped=Boolean(frame[4]);
    pending={prefix:[frame[1],"verified",sequence,port].join("|")+(scoped?"|":""),scoped,signal,resolve,reject};
    signal.addEventListener("abort",()=>{if(pending?.signal===signal)stop();},{once:true});
    emit("socket",sequence,port,key);
  });
  const client=frame[4]?ownerReader((key,seq,signal)=>exchange(key,seq,"owner",signal)):reader(exchange);
  if(frame[3]==="I")await identify(expected,emit,client,Boolean(frame[4]));
  else if(frame[3]==="S"||frame[3]==="D")await readDetails(expected,frame[3]==="D",emit,client);
  else await measure(expected,frame[3]==="1",emit,client);
  clearTimeout(watchdog);
  process.stdin.pause();process.stdin.destroy();
  process.stdout.end(()=>process.exit(0));
});
/* END: Private handles */
