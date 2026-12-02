const ApiError = require('../utils/ApiError');
const templates = {
 agile_scrum: ['Product backlog','Sprint planning','Development','Testing','Sprint review!','Retrospective'],
 waterfall: ['Requirements!','System design!','Implementation','Integration testing','Acceptance!','Deployment','Maintenance'],
 v_model: ['Requirements!','System design!','Architecture','Module design','Implementation','Unit verification','Integration verification','System verification','Acceptance!'],
 spiral: ['Objectives','Risk assessment!','Prototype','Evaluation!'],
 iterative: ['Initial requirements','Design','Implementation','Evaluation!','Refinement'],
 incremental: ['Scope and priorities!','Increment design','Implementation','Integration testing','Increment acceptance!','Delivery'],
 hybrid: ['Requirements!','Planning','Development','Verification','Release approval!','Delivery'],
};
const repeatable = ['agile_scrum','spiral','iterative','incremental'];
function build(methodology, cycle=1, custom) {
 const names = custom || templates[methodology];
 if (!names) throw ApiError.validation({methodology:['Unknown methodology']});
 return names.map((raw,i)=>({id:`${cycle}-${i+1}`,name:raw.replace(/!$/,''),gate:raw.endsWith('!'),dependsOn:i?[`${cycle}-${i}`]:[],status:'pending'}));
}
function initial(methodology,custom) { return {methodology,cycle:1,phases:build(methodology,1,custom),history:[],revision:0}; }
function transition(workflow, action, phaseId, actor) {
 const w=JSON.parse(JSON.stringify(workflow));
 if(action==='next_cycle') {
  if(!repeatable.includes(w.methodology)||!w.phases.every(p=>p.status==='completed')) throw ApiError.conflict('Complete the current cycle first; only cyclic methodologies support another cycle.');
  w.cycle++; w.phases=build(w.methodology,w.cycle);
 } else {
  const p=w.phases.find(p=>p.id===phaseId);
  if(!p) throw ApiError.notFound('Phase not found.');
  if(action==='start' && p.status==='pending' && p.dependsOn.every(id=>w.phases.some(q=>q.id===id&&q.status==='completed'))) p.status='active';
  else if(action==='complete' && p.status==='active') p.status=p.gate?'awaiting_approval':'completed';
  else if(action==='approve' && p.status==='awaiting_approval') p.status='completed';
  else if(action==='reject' && p.status==='awaiting_approval') p.status='active';
  else throw ApiError.conflict('Invalid phase transition or incomplete dependencies.');
 }
 w.history.push({action,phaseId:phaseId||null,cycle:w.cycle,actor,at:new Date().toISOString()}); w.revision++; return w;
}
module.exports={initial,transition,repeatable};
