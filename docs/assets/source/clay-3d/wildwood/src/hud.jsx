import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {MemoryRouter} from 'react-router-dom'
import ParkHud,{ParkIcon} from 'game-hud'
const places=['내 파크','파라','정문','선착장','바위 아치','숲','해안 바위','담장','관람대','서식지','관람길','진입로','북쪽 숲','동쪽 풀밭']
const moves={Idle:'대기',Walk:'걷기',Graze:'먹기',Greet:'인사',Nap:'낮잠'}
const inventory=['wood','stone','metal'].map(material=>({material,amount:0}))
export function mount(api){
 let redraw=()=>{}
 function Game(){
  const [panel,set]=useState(null),[hidden,setHidden]=useState(['#11','#5','#12','#13','#00'].includes(location.hash)),[atlas,setAtlas]=useState(false),[scale,resize]=useState(1),[direction,reset]=useState([0,0]),[open,details]=useState(false)
  const [state,update]=useState(api.read())
  redraw=()=>update(api.read())
  const {where,action,play,grid}=state
  const go=i=>{set(null);api.go(i)}
  const toggle=p=>set(panel===p?null:p)
  const island=show=>{set(null);setAtlas(show);resize(1);reset([0,0]);details(false);api.island(show);if(!show)go(0)}
  const header={leader:'알렉스',menu:'더 보기',operations:'파크 운영',build:'건설',resources:'건설 자원',explore:'탐험',people:'위인'}
  const focus=where===1&&!grid
  const goBtn=i=><button key={i} data-p={i} onClick={()=>go(i)}>{places[i]}</button>
  const close=()=>set(null)
  const togglePlay=()=>api.start(!play)
  const sceneBtns=<><button id="play" onClick={togglePlay}>{play?'일시정지':'재생'}</button><button id="hide" onClick={()=>{close();setHidden(true)}}>화면만 보기</button></>
  const zoom=<div className="park-hud__plate park-hud__zoom" role="group" aria-label="지도 확대와 축소">
  {['plus','minus','fit'].map((name,i)=><button key={name} id={['plus','minus','fit'][i]} aria-label={['지도 확대','지도 축소',atlas?'내 파크로 돌아가기':'섬 전체 보기'][i]} title={['지도 확대','지도 축소',atlas?'내 파크로 돌아가기':'섬 전체 보기'][i]} onClick={()=>i===2?island(!atlas):atlas?resize(Math.min(3.7,Math.max(1,scale*(i===0?1.25:.8)))):api.zoom(i===0?.8:1.25)}><ParkIcon name={atlas&&i===2?'home':name}/></button>)}
  </div>
  if(hidden)return <div id="clean"><button onClick={()=>setHidden(false)} className="park-hud__plate" id="restore">메뉴 표시</button></div>
  if(atlas)return <div id="atlas" onPointerDown={e=>{if(e.target.closest('button'))return;e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){reset(([x,y])=>[Math.min(innerWidth*.44,Math.max(-innerWidth*.44,x+e.movementX)),Math.min(innerHeight*.42,Math.max(-innerHeight*.42,y+e.movementY))])}}}>
    <div id="islandimg" style={{width:'min('+(scale*99)+'vw,'+(scale*198)+'vh)',marginLeft:direction[0],marginTop:direction[1]}}><div className="plot"/><button className="park-island-overview__pin park-hud__plate" onClick={()=>island(false)}><ParkIcon name="home"/>내 파크</button></div>
    <h1 className="park-island-overview__title park-hud__plate">섬 전체 지도</h1><button className="park-island-overview__parcels park-hud__plate" onClick={()=>details(!open)}><strong>부지 확장</strong><small>보유 400칸</small></button>
    {open&&<div className="park-hud__plate" id="islandInfo">초승달 만의 시작 부지는 20 × 20칸이에요. 이 시연에서는 필지를 구매할 수 없어요.</div>}{zoom}</div>
  return <>
  {!focus&&!grid&&<div style={{display:'contents'}} onClickCapture={e=>{
   const a=e.target.closest('a');if(!a)return;e.preventDefault();e.stopPropagation()
   if(a.pathname==='/dinosaur'||a.getAttribute('href')==='/dinosaur')go(1)
   else toggle(a.getAttribute('href')==='/great-figures'?'people':'explore')
  }}>
    <ParkHud leaderId="alex" level={2} expPercent={22} isOpen operationAlerts={0} gold={10000} goldCapacity={25000} inventory={inventory} builders={{available:1,total:1}} panel={panel} isPlacing={false} onPanel={toggle} onResources={()=>toggle('resources')}/>
  </div>}
  {zoom}
  {(focus||grid||where!==0)&&<button id="back" style={(!focus&&!grid)?{top:"calc(var(--park-hud-top) + 66px)"}:{}} className="park-hud__plate" onClick={()=>go(0)}>내 파크</button>}
  {grid&&<small id="plans" className="park-hud__plate">건설 부지 · 400칸</small>}
  {focus&&<div className="park-hud__plate" id="actions">{Object.keys(moves).map(k=><button key={k} data-a={k} aria-pressed={k===action} onClick={()=>api.act(k)}>{moves[k]}</button>)}<button onClick={togglePlay} aria-label={play?'일시정지':'재생'}>{play?'Ⅱ':'▶'}</button></div>}
  {panel&&<section className={'park-world__drawer park-world__drawer--'+(panel==='leader'||panel==='people'?'leader':'quick')+' park-hud__plate detail'} aria-label={header[panel]}>
  <h2>{header[panel]}</h2><button className="park-world__close" onClick={close} aria-label="닫기"><ParkIcon name="close"/></button>
  {(panel==='leader'||panel==='people')&&<p>알렉스 · 사육 리더<br/>공룡의 허기가 늘고 행복도가 떨어지는 속도가 15% 느려져요.</p>}
  {panel==='resources'&&<p>골드 10,000 / 25,000<br/>목재 0 · 석재 0 · 금속 0<br/>현장 미리보기용 예시예요.</p>}
  {panel==='operations'&&<p>개장 중 · 초원 서식지 1곳<br/>파라사우롤로푸스 1마리</p>}
  {panel==='menu'&&<p>초승달 만 · 3D 미리보기</p>}
  {panel==='build'&&<p>시작 부지 20 × 20칸<br/>이 화면에서는 건설 위치만 살펴볼 수 있어요.</p>}
  <div className="park-hud__quick-items">
  {panel==='menu'&&<>{places.map((_,i)=>goBtn(i))}{sceneBtns}</>}
  {panel==='operations'&&<>{goBtn(2)}{goBtn(3)}{sceneBtns}</>}
  {panel==='explore'&&<>{goBtn(5)}{goBtn(6)}<button onClick={()=>island(true)}>섬 전체 보기</button></>}
  {panel==='build'&&<><button onClick={()=>{close();api.grid()}}>건설 격자 보기</button><button onClick={()=>island(true)}>부지 확장</button></>}
  {panel==='resources'&&<button onClick={()=>set('build')}>건설</button>}
  {(panel==='people'||panel==='leader')&&goBtn(1)}
  </div></section>}
  </>
 }
 flushSync(()=>createRoot(document.querySelector('#ui')).render(<MemoryRouter><Game/></MemoryRouter>))
 return ()=>redraw()
}
