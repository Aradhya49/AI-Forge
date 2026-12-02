const Project=require('../models/Project');
const {loadReadable,loadManageable}=require('./project.service');
const engine=require('./workflow.engine');
const ApiError=require('../utils/ApiError');
async function get(user,id){const p=await loadReadable(id,user);return p.workflow||null;}
async function mutate(user,id,body={}){
 const p=await loadManageable(id,user);
 if(p.status==='archived') throw ApiError.conflict('Archived projects are read-only.');
 let w, filter={_id:p._id,methodology:p.methodology,status:{$ne:'archived'}};
 if(body.action==='initialize'){
  if(p.workflow) throw ApiError.conflict('Workflow already initialized.');
  let custom;
  if(body.custom!==undefined){
   if(p.methodology!=='hybrid'||!Array.isArray(body.custom)||body.custom.length<2||body.custom.length>15||body.custom.some(x=>typeof x!=='string'||!x.trim()||x.length>80||!x.replace(/!$/,'').trim())) throw ApiError.validation({custom:['Provide 2–15 valid custom phase names for Hybrid only.']});
   custom=body.custom.map(x=>x.trim());
  }
  w=engine.initial(p.methodology,custom);filter.workflow={$exists:false};
 }else{
  if(!p.workflow) throw ApiError.conflict('Initialize the workflow first.');
  if(body.revision!==p.workflow.revision) throw ApiError.conflict('Workflow changed. Refresh and retry.');
  filter['workflow.revision']=p.workflow.revision;
  w=engine.transition(p.workflow,body.action,body.phaseId,String(user._id));
 }
 const current=w.phases.find(x=>x.status!=='completed');
 const result=await Project.updateOne(filter,{$set:{workflow:w,currentPhase:current?current.name:'Cycle complete'}});
 if(!result.matchedCount) throw ApiError.conflict('Workflow changed. Refresh and retry.');
 return w;
}
module.exports={get,mutate};
