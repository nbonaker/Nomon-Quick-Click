// Each thread reads its own cache connection. Only the coordinator issues
// live requests (one shared concurrency limit) and writes either database.
import {Worker, parentPort, workerData} from 'node:worker_threads';
import {connect} from './cache.mjs';
import {runBlock} from './trial.mjs';

if (parentPort && workerData?.predictionCache) {
    const pending=new Map();
    let next=0;
    const onMiss=(effect,complete)=>new Promise((resolve,reject)=>{
        const id=++next;
        pending.set(id,{resolve,reject});
        parentPort.postMessage({id,effect,complete});
    });
    const cache=await connect(workerData.predictionCache,{offline:true,onMiss});
    parentPort.on('message',async msg=>{
        if(msg.id){
            const waiter=pending.get(msg.id);
            pending.delete(msg.id);
            if(msg.error)waiter.reject(msg.error);
            else waiter.resolve(msg.reply);
            return;
        }
        try{
            const before=cache.stats.hits;
            const result=await runBlock(msg.arm,msg.job,cache,{trace:msg.trace});
            parentPort.postMessage({result,hits:cache.stats.hits-before});
        }catch(error){parentPort.postMessage({error});}
    });
}

export function blockWorker(predictionCache,cache){
    const thread=new Worker(new URL(import.meta.url),{workerData:{predictionCache}});
    let current,failed;
    function fail(error){
        failed=error;
        current?.reject(error);
    }
    thread.on('error',fail);
    thread.on('exit',code=>fail(new Error('Block worker exited with code '+code)));
    thread.on('message',async msg=>{
        if(msg.id){
            try{
                const reply=await cache.predict(msg.effect,msg.complete);
                thread.postMessage({id:msg.id,reply});
            }catch(error){thread.postMessage({id:msg.id,error});}
            return;
        }
        if(msg.error)current.reject(msg.error);
        else {
            cache.stats.hits+=msg.hits;
            current.resolve(msg.result);
        }
        current=null;
    });
    return {
        run(arm,job,trace){
            if(failed)throw failed;
            if(current)throw Error('Busy block worker');
            return new Promise((resolve,reject)=>{
                current={resolve,reject};
                thread.postMessage({arm,job,trace});
            });
        },
        close:()=>thread.terminate()
    };
}
