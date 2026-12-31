import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// 화면을 띄우지 않고 실제 설정과 출제·카드 생성 함수를 실행한다.
const html = readFileSync(new URL('../find/index.html', import.meta.url), 'utf8');
const config = html.slice(html.indexOf('const GAME_CONFIG ='), html.indexOf('const TYPE_LABELS ='));
const functions = ['pick','shuffle','randomTypes','makeSequence','makeDeck','cropBounds']
  .map(name => html.match(new RegExp('function '+name+'\\([^]*?\\n    }'))[0]).join('\n');

function quiz(count = 5) {
  const env = {document:{documentElement:{dataset:{access:'open'}}}, roundIndex:0};
  const game = runInNewContext(config+functions+`
    const roundConfig=GAME_CONFIG;
    const characters=Object.keys(GAME_CONFIG.characters).slice(0,${count}).map(name=>({name}));
    ({characters,randomTypes,makeSequence,makeDeck,cropBounds,config:GAME_CONFIG})
  `,env);
  return {env,...game};
}

test('첫 세 문제는 전체 그림, 큰 조각, 이름 연결 순서이고 어려운 유형은 뒤에서만 나온다',()=>{
  const {env,config,randomTypes,makeSequence,cropBounds,characters}=quiz();
  assert.equal(config.previewSeconds,3);
  assert.equal(config.roundSeconds,5);
  for (let i=0;i<100;i++) {
    const plan=randomTypes();
    assert.deepEqual(Array.from(plan.slice(0,2)),['match','picture']);
    assert.ok(['chooseName','findByName'].includes(plan[2]));
    assert.ok(['pieces','sequence'].includes(plan[3]));
    assert.ok(['missingName','missingPicture'].includes(plan[4]));
    assert.equal(new Set(plan).size,5);
  }
  env.types=randomTypes();
  env.roundIndex=1;
  assert.equal(cropBounds({naturalWidth:1000,naturalHeight:1200},[.5,.5]).size,650);
  env.roundIndex=3;
  assert.equal(makeSequence(characters[0]).length,3);
});

test('일반 보기 수와 친구 종류를 단계적으로 늘리고 정답과 오답은 균등하게 배치한다',()=>{
  const {env,config,makeDeck,characters}=quiz();
  assert.deepEqual(Array.from(config.roundCardCounts),[6,9,12,16,20]);
  const target=characters[0];
  for(const [i,count] of config.roundCardCounts.entries()){
    env.roundIndex=i;
    const type=['match','picture','chooseName','pieces','missingName'][i];
    const points=[[.2,.3],[.8,.7]];
    for(const friend of characters) friend.centers=points;
    const deck=makeDeck({type,target,answerPoints:points},count);
    assert.equal(deck.length,count);
    const choices=new Set(deck.map(card=>card.choice));
    assert.equal(choices.size,[3,3,4,4,5][i]);
    assert.ok(choices.has(target));
    for(const c of choices) assert.equal(deck.filter(card=>card.choice===c).length,count/choices.size);
    assert.equal(makeDeck({type:'text',target:'정답'},count).length,count);
  }
  assert.equal(makeDeck({type:'sequence',target},16).length,5);
});

test('그림이 부족하면 빠진 친구를 묻지 않고 두 종류로는 순서 문제를 내지 않는다',()=>{
  for(const count of [2,3,4]){
    const {randomTypes}=quiz(count);
    const plan=randomTypes();
    assert.ok(['chooseName','findByName'].includes(plan[4]));
    assert.notEqual(plan[2],plan[4]);
    if(count===2) assert.equal(plan[3],'pieces');
  }
});
