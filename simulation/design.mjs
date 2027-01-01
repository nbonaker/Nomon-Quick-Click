import assert from 'node:assert/strict';
import {settings} from './rcs.mjs';

const integer = (n,max) => Number.isInteger(n) && n>=1 && n<=max;
export const families = ['grouped','likely','eowfull','spin','rcs','spinx','sureclick'];

export function generate(grid) {
    assert(grid.eowPhases===undefined,'The EOW phase sweep was retired. Remove eowPhases from the grid.');
    const arms=[];
    for(const pair of grid.speedPairs) {
        assert(Array.isArray(pair)&&pair.length===2&&pair.every(s=>integer(s,20)),'Invalid speed pair');
        const [l,w]=pair;
        for(const u of grid.uniformWeights) {
            assert(Number.isFinite(u)&&u>=0&&u<=1,'Invalid uniform weight');
            function add(family,variant,options,layouts){
                const id=[variant,'l'+l,'w'+w,'u'+u].join('-');
                arms.push({id,family,layouts,options:{rotateIndex:l,wordRotateIndex:w,uniformWeight:u,letterModel:'hybrid',...options}});
            }
            for(const n of grid.wordsPerLetter) {
                assert(integer(n,3));
                add('grouped','grouped'+n,{wordsPerLetter:n},['original'+n,'top'+n]);
            }
            for(const n of grid.likelyCounts) {
                assert(integer(n,18));
                add('likely','likely'+n,{likelyCount:n},['likely'+n]);
            }
            // Preserve the screened Full IDs and standard phases. See FIXES.md.
            add('eowfull','eowfull-default',{eow:true,repeat:'full'},['eowfull']);
            for(const c of grid.spinCompletions)for(const b of grid.spinComplete){
                assert(integer(c,4)&&integer(b,4));
                add('spin','spin'+c+'x'+b,{spin:true,spinCompletions:c,spinComplete:b,spinSearch:'top2-half'},['spin']);
            }
        }
    }
    for(const count of grid.scanCounts)for(const speed of grid.scanSpeeds)for(const extra of grid.extraMs){
        assert(integer(count,7)&&integer(speed,20)&&Number.isInteger(extra/200)&&extra>=0&&extra<=1800);
        const scan=settings[(count-1)*200+(speed-1)*10+extra/200];
        arms.push({id:'rcs'+count+'-s'+speed+'-x'+extra,family:'rcs',layouts:['rcs'],scan});
    }
    assert.equal(new Set(arms.map(a=>a.id)).size,arms.length,'Duplicate configurations');
    return arms;
}

export const pilotIds=[
    'grouped1-l2-w5-u0','grouped2-l2-w5-u0','grouped3-l2-w5-u0',
    'likely3-l2-w5-u0','likely5-l2-w5-u0',
    'eowfull-default-l2-w5-u0','spin4x1-l2-w3-u0.01','rcs7-s14-x200'
];

// SpinX is an optional matched follow-up to Spin.
export function spinXVariants(arms) {
    return arms.filter(a=>a.family==='spin').map(a=>{
        const {spin,spinSearch,...options}=a.options;
        return {id:a.id.replace(/^spin/,'spinx'),family:'spinx',
            options:{...options,spinx:true},layouts:['spinx']};
    });
}

// Opt in so earlier QuickClick / RCS schedules keep their original size.
export function sureClickVariants({sureclick}) {
    if(!sureclick)return [];
    const result=[];
    for(const speed of sureclick.speeds)for(const uniformWeight of sureclick.uniformWeights)
        for(const bandwidth of sureclick.bandwidths){
            assert(integer(speed,20)&&Number.isFinite(uniformWeight)&&uniformWeight>=0&&uniformWeight<1);
            assert(['fixed','adaptive'].includes(bandwidth));
            result.push({id:'sureclick-s'+speed+'-u'+uniformWeight+'-'+bandwidth,
                family:'sureclick',layouts:['sureclick'],sureclick:{speed,uniformWeight,bandwidth}});
        }
    assert.equal(new Set(result.map(a=>a.id)).size,result.length,'Duplicate SureClick configurations');
    return result;
}

// A shared choice runs on every profile. A personal choice runs only on
// the profiles that chose it. Schedule each (setting, profile) exactly once.
export function assignedArms(grid,choices,users) {
    const arms=generate(grid);
    const byId=new Map([...arms,...spinXVariants(arms),...sureClickVariants(grid)].map(a=>[a.id,a]));
    const selected=new Map();
    assert(choices && Object.keys(choices).length,'Empty assignments');
    for(const [family,row] of Object.entries(choices)){
        assert(families.includes(family),'Unknown family '+family);
        assert.deepEqual(Object.keys(row).sort(),['shared',...users].sort(),'Incomplete assignments for '+family);
        for(const user of ['shared',...users]){
            assert.equal(byId.get(row[user])?.family,family,'Invalid setting for '+family+' / '+user);
        }
        const arm=byId.get(row.shared);
        selected.set(arm.id,{...arm,profiles:[...users]});
    }
    for(const row of Object.values(choices)){
        for(const user of users){
            const id=row[user];
            if(id===row.shared)continue;
            if(!selected.has(id))selected.set(id,{...byId.get(id),profiles:[]});
            selected.get(id).profiles.push(user);
        }
    }
    return [...selected.values()];
}
