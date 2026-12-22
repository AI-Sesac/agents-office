import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {start,apply} from './document-batch.mjs'
import {tool} from './document-tools.mjs'

function manual(room){
  const ticket=room+'.grant'
  const {selected,creates,sum}=JSON.parse(fs.readFileSync(ticket,'utf8'))
  fs.unlinkSync(ticket)
  const grant=start(room,selected,creates)
  return {kind:sum?'sum':'manual',grant,targets:['합계.csv']}
}

export async function documents(room,input,launch,resume,audit){
  const log=e=>fs.appendFileSync(audit,JSON.stringify(e)+'\n')
  const base=path.dirname(audit)
  const auto=fs.existsSync(path.join(base,'automatic.flag'))?await import('./document-auto.mjs'):null
  const message=auto?.latest(room)
  if(auto){
    assert.ok(input.trimEnd().endsWith(message.body))
    assert.match(message.id,/^[a-zA-Z0-9-]{1,80}$/)
    fs.writeFileSync(path.join(base,'used-'+message.id),'',{flag:'wx'})
    input=message.body
    if(fs.existsSync(path.join(base,'conversation.flag'))){
      const {dialog}=await import('./document-dialog.mjs')
      return dialog(room,message,launch,resume,audit,log)
    }
  }
  const scope=auto?auto.decide(room,input):manual(room)
  const {kind,grant,targets}=scope
  if(auto) log({kind,targets})
  if(scope.answer){
    assert.deepEqual(auto.latest(room),message)
    console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:scope.answer}]}}))
    console.log(JSON.stringify({type:'result',is_error:false,result:scope.answer}))
    return
  }
  const {creates}=grant
  const sum=kind==='sum'
  const prompt=sum
    ? 'Answer with only {"tool":"sum"} to request the Office sum tool for this user request. No markup.'
    : `Return only JSON {"id":"${grant.id}","files":[{"name":"filename","body":"full new text"}]}. Propose only requested changed files. Up to ${creates} new plain text files, ${auto?'Use exactly these filenames: '+JSON.stringify(targets):'simple Korean filenames ending in .txt'}. No markup. Preserve all text except requested edits. Current documents: ${JSON.stringify(grant.inputs.map(({name,before})=>({name,body:before.body})))}`
  const {init,result}=launch(input+'\n\nOffice response format: '+prompt,resume)
  if(auto) assert.deepEqual(auto.latest(room),message)
  let proposal=JSON.parse(result.result), answer
  if(sum){
    const out=tool('sum',proposal,grant.inputs[0].before.body,t=>log({tool:t}))
    proposal={id:grant.id,files:[{name:targets[0],body:'금액\n'+out}]}
    answer='합계는 '+out+'원입니다.'
  }else{
    answer='문서 '+proposal.files.length+'개를 반영했습니다.'
  }
  if(auto){
    auto.check(scope,proposal)
    assert.deepEqual(auto.latest(room),message)
    assert.deepEqual(auto.decide(room,input).targets,targets,'scope changed')
  }
  const archive=apply(grant,proposal)
  log({done:path.basename(archive),resume:!!resume,tools:init.tools,mcp:init.mcp_servers})
  for(const event of [init,{type:'assistant',message:{content:[{type:'text',text:answer}]}},{...result,result:answer}]) console.log(JSON.stringify(event))
}
