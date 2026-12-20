import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {start,apply} from './document-batch.mjs'
import {tool} from './document-tools.mjs'

export function documents(room,input,launch,resume,audit){
  const ticket=room+'.grant'
  const {selected,creates,sum}=JSON.parse(fs.readFileSync(ticket,'utf8'))
  fs.unlinkSync(ticket)
  const grant=start(room,selected,creates)
  const prompt=sum
    ? 'Answer with only {"tool":"sum"} to request the Office sum tool for this user request. No markup.'
    : `Return only JSON {"id":"${grant.id}","files":[{"name":"filename","body":"full new text"}]}. Propose only requested changed files. Up to ${creates} new plain text files, simple Korean filenames ending in .txt. No markup. Preserve all text except requested edits. Current documents: ${JSON.stringify(grant.inputs.map(({name,before})=>({name,body:before.body})))}`
  const {init,result}=launch(input+'\n\nOffice response format: '+prompt,resume)
  let proposal=JSON.parse(result.result), answer
  if(sum){
    const out=tool('sum',proposal,grant.inputs[0].before.body,t=>fs.appendFileSync(audit,JSON.stringify({tool:t})+'\n'))
    proposal={id:grant.id,files:[{name:'합계.csv',body:'금액\n'+out}]}
    answer='합계는 '+out+'원입니다.'
  }else{
    answer='문서 '+proposal.files.length+'개를 반영했습니다.'
  }
  const archive=apply(grant,proposal)
  fs.appendFileSync(audit,JSON.stringify({done:path.basename(archive),resume:!!resume,tools:init.tools,mcp:init.mcp_servers})+'\n')
  for(const event of [init,{type:'assistant',message:{content:[{type:'text',text:answer}]}},{...result,result:answer}]) console.log(JSON.stringify(event))
}
