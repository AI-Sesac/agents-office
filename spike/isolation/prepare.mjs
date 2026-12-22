// 맥의 앱 의존성으로 두 기기에서 쓸 인자 생성기만 묶는다.
import { createRequire } from 'node:module'
import path from 'node:path'

const {rolldown} = createRequire(new URL('../../app/package.json', import.meta.url))('rolldown')
const bundle = await rolldown({
  input: 'adapters',
  platform: 'node',
  plugins: [{
    name: 'adapters',
    resolveId: id => id === 'adapters' ? id : null,
    load: id => id === 'adapters' ? ['claude','agy','codex'].map(ai =>
      'export {' + ai + 'Args as ' + ai + '} from ' +
      JSON.stringify(path.resolve(import.meta.dirname,'../../app/src/ai',ai+'.ts'))
    ).join('\n') : null,
  }],
})
await bundle.write({format:'cjs',file:path.join(import.meta.dirname,'args.cjs')})
await bundle.close()
